
import { json, badRequest, handleOptions } from '../_shared/http.ts';
import {
  adminClient,
  requireUser,
  requireWorkspaceRole,
} from '../_shared/supabase.ts';

const ROLES = ['admin', 'operator', 'viewer'];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

Deno.serve(async (req) => {
  const preflight = handleOptions(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return badRequest('Método no permitido.', 405);
  }

  let workspaceId = '';
  let email = '';
  let role = 'operator';

  try {
    const body = await req.json();

    workspaceId = String(body.workspace_id ?? '').trim();
    email = String(body.email ?? '').trim().toLowerCase();
    role = String(body.role ?? 'operator').trim();
  } catch {
    return badRequest('JSON inválido.');
  }

  if (!workspaceId || !email) {
    return badRequest('workspace_id y email son obligatorios.');
  }

  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      workspaceId,
    )
  ) {
    return badRequest('El espacio de trabajo no es válido.');
  }

  if (email.length > 254 || !EMAIL_REGEX.test(email)) {
    return badRequest('El correo electrónico no es válido.');
  }

  if (!ROLES.includes(role)) {
    return badRequest('Rol inválido.');
  }

  let callerId = '';

  try {
    const { user } = await requireUser(req);
    callerId = user.id;

    await requireWorkspaceRole(
      callerId,
      workspaceId,
      ['owner', 'admin'],
    );
  } catch (err) {
    return json(
      {
        error: err instanceof Error
          ? err.message
          : 'No autorizado.',
      },
      401,
    );
  }

  const admin = adminClient();

  // No permitir duplicar una membresía existente.
  const { data: existingMembers, error: memberCheckError } = await admin
    .from('workspace_members')
    .select('user_id')
    .eq('workspace_id', workspaceId);

  if (memberCheckError) {
    return badRequest('No se pudo verificar el equipo.', 500);
  }

  // Buscar la cuenta por correo sin concederle acceso automáticamente.
  let existingUserId: string | null = null;
  let page = 1;

  while (page <= 20 && !existingUserId) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage: 200,
    });

    if (error) {
      return badRequest('No se pudo verificar la cuenta destinataria.', 500);
    }

    const found = data.users.find(
      (user) => (user.email ?? '').toLowerCase() === email,
    );

    if (found) {
      existingUserId = found.id;
      break;
    }

    if (data.users.length < 200) break;
    page += 1;
  }

  if (existingUserId) {
    const alreadyMember = existingMembers.some(
      (member) => member.user_id === existingUserId,
    );

    if (alreadyMember) {
      return badRequest(
        'Esta persona ya pertenece al espacio de trabajo.',
        409,
      );
    }

    // La persona ya tiene cuenta: el administrador la habilita directamente
    // en este workspace, sin crear otra cuenta ni enviar una invitación vacía.
    const { error: memberError } = await admin
      .from('workspace_members')
      .insert({
        workspace_id: workspaceId,
        user_id: existingUserId,
        role,
      });

    if (memberError) {
      return badRequest(
        'No se pudo habilitar el acceso de esta cuenta al espacio de trabajo.',
        500,
      );
    }

    const { error: auditError } = await admin
      .from('security_events')
      .insert({
        workspace_id: workspaceId,
        actor_id: callerId,
        event: 'member.enable_existing',
        severity: 'info',
        details: { email, role },
      });

    return json({
      ok: true,
      user_id: existingUserId,
      role,
      invited: false,
      audit_warning: Boolean(auditError),
    });
  }

  const appUrl = Deno.env.get('APP_URL');

  if (!appUrl) {
    return badRequest('La URL de la aplicación no está configurada.', 500);
  }

  let redirectUrl: URL;

  try {
    redirectUrl = new URL(appUrl);

    if (
      redirectUrl.protocol !== 'https:' &&
      redirectUrl.hostname !== 'localhost' &&
      redirectUrl.hostname !== '127.0.0.1'
    ) {
      return badRequest('La URL de redirección no es segura.', 500);
    }
  } catch {
    return badRequest('La URL de la aplicación no es válida.', 500);
  }

  // The database trigger authorizes account creation through this table.
  // It must exist before inviteUserByEmail inserts the auth user.
  const { data: previousAuthorization, error: authorizationCheckError } = await admin
    .from('authorized_emails')
    .select('id, role, consumed_at')
    .eq('workspace_id', workspaceId)
    .eq('email', email)
    .maybeSingle();

  if (authorizationCheckError) {
    return badRequest('No se pudo preparar la autorización privada.', 500);
  }

  const { error: authorizationError } = await admin
    .from('authorized_emails')
    .upsert(
      {
        email,
        workspace_id: workspaceId,
        role,
        invited_by: callerId,
        consumed_at: null,
      },
      { onConflict: 'email,workspace_id' },
    );

  if (authorizationError) {
    return badRequest('No se pudo preparar la autorización privada.', 500);
  }

  const { data: invite, error: inviteError } =
    await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo: redirectUrl.toString(),
    });

  if (inviteError || !invite?.user?.id) {
    if (!previousAuthorization) {
      await admin
        .from('authorized_emails')
        .delete()
        .eq('workspace_id', workspaceId)
        .eq('email', email)
        .is('consumed_at', null);
    } else if (previousAuthorization.role !== role || previousAuthorization.consumed_at !== null) {
      await admin
        .from('authorized_emails')
        .update({ role: previousAuthorization.role, consumed_at: previousAuthorization.consumed_at })
        .eq('id', previousAuthorization.id);
    }
    return badRequest(
      'No se pudo enviar la invitación. Verifica la configuración del correo e inténtalo nuevamente.',
      502,
    );
  }

  const invitedUserId = invite.user.id;

  // Solo se crea la membresía después de que Supabase acepta
  // la invitación de una cuenta nueva.
  const { error: insertError } = await admin
    .from('workspace_members')
    .upsert(
      {
        workspace_id: workspaceId,
        user_id: invitedUserId,
        role,
      },
      {
        onConflict: 'workspace_id,user_id',
      },
    );

  if (insertError) {
    // La invitación de Auth ya fue emitida. No ocultar el fallo
    // de asignación de membresía.
    await admin.from('security_events').insert({
      workspace_id: workspaceId,
      actor_id: callerId,
      event: 'member.invite_membership_failed',
      severity: 'error',
      details: { email, role },
    });

    return badRequest(
      'La invitación fue emitida, pero no se pudo asignar la membresía. Se requiere revisión administrativa.',
      500,
    );
  }

  const { error: auditError } = await admin
    .from('security_events')
    .insert({
      workspace_id: workspaceId,
      actor_id: callerId,
      event: 'member.invite',
      severity: 'info',
      details: { email, role },
    });

  if (auditError) {
    // La operación principal se completó, pero dejamos constancia
    // en la respuesta de que el registro de auditoría falló.
    return json(
      {
        ok: true,
        invited: true,
        audit_warning: true,
      },
      200,
    );
  }

  return json({
    ok: true,
    invited: true,
  });
});

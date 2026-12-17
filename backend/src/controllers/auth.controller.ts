import { Request, Response } from 'express';
import { OAuth2Client } from 'google-auth-library';
import jwt from 'jsonwebtoken';
import { query } from '../db';
import { auth as firebaseAuth } from '../config/firebase';

const client = new OAuth2Client();
const JWT_SECRET = process.env.JWT_SECRET || 'EPS_MOYOBAMBA_SECRET_KEY_2026';
if (!process.env.JWT_SECRET && process.env.NODE_ENV === 'production') {
  console.warn('⚠️ [SEGURIDAD] JWT_SECRET no está definido en variables de entorno de producción.');
}

export const googleAuth = async (req: Request, res: Response) => {
  try {
    const { idToken, email: bodyEmail, provider, appleId: bodyAppleId } = req.body;

    if (!idToken && !bodyEmail) {
      return res.status(400).json({ message: 'Token de Autenticación o Correo no proporcionado.' });
    }

    const isDirectPlaceholder =
      !idToken ||
      idToken === 'direct_web_auth' ||
      idToken === 'direct_auth_token' ||
      idToken === 'mock_token_or_google_token';

    let email = '';
    let googleId = '';
    let appleId = bodyAppleId || '';

    // 1. Si llega un idToken real, verificar criptográficamente con Firebase Admin o Google OAuth2 (NO usar jwt.decode sin firma)
    if (!isDirectPlaceholder) {
      let verified = false;
      if (firebaseAuth) {
        try {
          const decodedFb = await firebaseAuth.verifyIdToken(String(idToken));
          if (decodedFb && decodedFb.email) {
            email = decodedFb.email.toLowerCase();
            googleId = decodedFb.uid || '';
            verified = true;
          }
        } catch {
          // Intentar Google OAuth2 verifyIdToken abajo
        }
      }

      if (!verified) {
        try {
          const ticket = await client.verifyIdToken({ idToken: String(idToken) });
          const payload = ticket.getPayload();
          if (payload && payload.email) {
            email = payload.email.toLowerCase();
            googleId = payload.sub || '';
            verified = true;
          }
        } catch (verifyErr) {
          console.warn('Google/Firebase verifyIdToken rechazado:', verifyErr);
        }
      }

      if (!verified) {
        return res.status(401).json({ message: 'Token OAuth inválido o expirado. Inicie sesión nuevamente.' });
      }
    } else {
      // Flujo de acceso directo por correo corporativo registrado (puede desactivarse con ALLOW_DIRECT_EMAIL_AUTH=false)
      if (process.env.ALLOW_DIRECT_EMAIL_AUTH === 'false') {
        return res.status(401).json({ message: 'El acceso sin verificación OAuth está deshabilitado. Inicie sesión con Google.' });
      }
      email = bodyEmail ? String(bodyEmail).trim().toLowerCase() : '';
    }

    if (!email) {
      return res.status(401).json({ message: 'No se pudo obtener un correo válido de autenticación.' });
    }

    // 3. STRICT CHECK: Check if user exists in personal_operativo or usuarios by email or apple_id
    const userRes = await query(`
      SELECT 
        COALESCE(u.id, p.id) as id,
        p.id as personal_id,
        COALESCE(u.email, p.email) as email,
        CASE 
          WHEN p.id IS NOT NULL THEN CONCAT(p.nombres, ' ', p.apellidos)
          ELSE u.nombres
        END as nombres,
        COALESCE(u.rol, p.tipo_personal) as rol,
        COALESCE(u.estado, p.estado) as estado,
        p.dni,
        p.telefono,
        p.licencia_conducir as licencia
      FROM usuarios u
      FULL OUTER JOIN personal_operativo p ON LOWER(TRIM(p.email)) = LOWER(TRIM(u.email))
      WHERE LOWER(TRIM(COALESCE(u.email, p.email))) = $1
         OR ($2 <> '' AND u.apple_id = $2)
    `, [email, appleId || '']);

    if (userRes.rows.length === 0) {
      const isRelay = email.includes('privaterelay.appleid.com');
      return res.status(403).json({
        message: isRelay
          ? `Apple ha ocultado su correo con una dirección privada (${email}). Por favor, ingrese manualmente su correo registrado en EPS Moyobamba en el campo de texto para vincular su acceso.`
          : `Acceso Denegado: El correo (${email}) no está registrado en la base de datos de EPS Moyobamba. Debe estar registrado en el Personal Operativo o Administradores del sistema.`,
        unauthorizedEmail: email,
        isAppleRelay: isRelay,
        appleId: appleId || null,
      });
    }

    const user = userRes.rows[0];

    if (user.estado !== 'ACTIVO') {
      return res.status(403).json({
        message: `Acceso Denegado: Su cuenta (${email}) se encuentra INACTIVA en la base de datos. Contacte a la administración de EPS Moyobamba.`,
      });
    }

    // Update google_id or apple_id if available in usuarios table
    if (googleId) {
      await query('UPDATE usuarios SET google_id = $1 WHERE LOWER(email) = $2', [googleId, email]).catch(() => {});
    }
    if (appleId) {
      await query('UPDATE usuarios SET apple_id = $1 WHERE LOWER(email) = $2', [appleId, email]).catch(() => {});
    }

    // 4. Generate JWT signed session token with strictly assigned database role
    const finalRol = (user.rol === 'AYUDANTE' ? 'GESTOR_ENTREGA' : user.rol) || 'OPERADOR_CAMPO';

    const token = jwt.sign(
      {
        id: user.id,
        personal_id: user.personal_id,
        email: user.email,
        nombres: user.nombres,
        rol: finalRol, // STRICT ROLE: 'SUPER_ADMIN', 'ADMIN', 'SUPERVISOR', 'CONDUCTOR', 'GESTOR_ENTREGA'
      },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.json({
      message: 'Autenticación exitosa',
      token,
      user: {
        id: user.id,
        personal_id: user.personal_id,
        email: user.email,
        nombres: user.nombres,
        rol: finalRol,
        estado: user.estado,
        dni: user.dni,
        telefono: user.telefono,
        licencia: user.licencia,
      },
    });
  } catch (error: any) {
    console.error('Error en autenticación OAuth:', error);
    res.status(500).json({ message: 'Error interno en autenticación', error: error.message });
  }
};

export const getMe = async (req: Request, res: Response) => {
  try {
    if (!req.user?.email) {
      return res.status(401).json({ message: 'No autenticado.' });
    }
    const userRes = await query(`
      SELECT 
        COALESCE(u.id, p.id) as id,
        p.id as personal_id,
        COALESCE(u.email, p.email) as email,
        CASE WHEN p.id IS NOT NULL THEN CONCAT(p.nombres, ' ', p.apellidos) ELSE u.nombres END as nombres,
        COALESCE(u.rol, p.tipo_personal) as rol,
        COALESCE(u.estado, p.estado) as estado,
        p.dni,
        p.telefono,
        p.licencia_conducir as licencia
      FROM usuarios u
      FULL OUTER JOIN personal_operativo p ON LOWER(TRIM(p.email)) = LOWER(TRIM(u.email))
      WHERE LOWER(TRIM(COALESCE(u.email, p.email))) = $1
      LIMIT 1
    `, [req.user.email.toLowerCase()]);

    if (userRes.rows.length === 0 || userRes.rows[0].estado !== 'ACTIVO') {
      return res.status(401).json({ message: 'Cuenta inactiva o no encontrada.' });
    }

    const u = userRes.rows[0];
    const finalRol = (u.rol === 'AYUDANTE' ? 'GESTOR_ENTREGA' : u.rol) || 'OPERADOR_CAMPO';
    return res.json({
      user: {
        id: u.id,
        personal_id: u.personal_id,
        email: u.email,
        nombres: u.nombres,
        rol: finalRol,
        estado: u.estado,
        dni: u.dni,
        telefono: u.telefono,
        licencia: u.licencia,
      },
    });
  } catch (error: any) {
    console.error('Error en getMe:', error);
    return res.status(500).json({ message: 'Error verificando sesión.' });
  }
};

export const appleAuth = googleAuth;
export const oAuthUnified = googleAuth;

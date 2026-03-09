const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const db = require('../db');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'tripai_secret_change_in_production';

// POST /api/auth/register
router.post('/register', async (req, res) => {
    try {
        const { name, email, password } = req.body;

        if (!name || !email || !password) {
            return res.status(400).json({ error: 'Todos os campos são obrigatórios.' });
        }

        if (password.length < 6) {
            return res.status(400).json({ error: 'A senha deve ter pelo menos 6 caracteres.' });
        }

        const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
        if (existing) {
            return res.status(409).json({ error: 'Este email já está cadastrado.' });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const result = db.prepare('INSERT INTO users (name, email, password) VALUES (?, ?, ?)').run(name, email, hashedPassword);

        const token = jwt.sign({ userId: result.lastInsertRowid }, JWT_SECRET, { expiresIn: '7d' });

        res.status(201).json({
            token,
            user: { id: result.lastInsertRowid, name, email },
        });
    } catch (err) {
        console.error('Register error:', err);
        res.status(500).json({ error: 'Erro interno do servidor.' });
    }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({ error: 'Email e senha são obrigatórios.' });
        }

        const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
        if (!user) {
            return res.status(401).json({ error: 'Email ou senha inválidos.' });
        }

        const valid = await bcrypt.compare(password, user.password);
        if (!valid) {
            return res.status(401).json({ error: 'Email ou senha inválidos.' });
        }

        const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: '7d' });

        res.json({
            token,
            user: { id: user.id, name: user.name, email: user.email },
        });
    } catch (err) {
        console.error('Login error:', err);
        res.status(500).json({ error: 'Erro interno do servidor.' });
    }
});

// POST /api/auth/forgot-password
router.post('/forgot-password', async (req, res) => {
    try {
        const { email } = req.body;

        if (!email || !email.trim()) {
            return res.status(400).json({ error: 'Email é obrigatório.' });
        }

        const user = db.prepare('SELECT id, name FROM users WHERE email = ?').get(email.trim());

        // Always return success to avoid email enumeration
        if (!user) {
            return res.json({
                message: 'Se o email estiver cadastrado, você receberá as instruções de recuperação.',
            });
        }

        // Invalidate any previous unused tokens for this user
        db.prepare('UPDATE password_resets SET used = 1 WHERE user_id = ? AND used = 0').run(user.id);

        // Generate a secure random token
        const resetToken = crypto.randomBytes(32).toString('hex');
        const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString(); // 1 hour

        db.prepare('INSERT INTO password_resets (user_id, token, expires_at) VALUES (?, ?, ?)').run(
            user.id,
            resetToken,
            expiresAt
        );

        // Send email via Gmail
        const appUrl = process.env.APP_URL || 'http://localhost:5173';
        const resetLink = `${appUrl}/reset-password/${resetToken}`;

        const nodemailer = require('nodemailer');
        const transporter = nodemailer.createTransport({
            service: 'gmail',
            auth: {
                user: process.env.GMAIL_USER,
                pass: process.env.GMAIL_APP_PASSWORD,
            },
        });

        await transporter.sendMail({
            from: `"TripAI" <${process.env.GMAIL_USER}>`,
            to: email.trim(),
            subject: '🔑 Redefinição de Senha — TripAI',
            html: `
                <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px; background: #ffffff; border-radius: 16px; border: 1px solid #e5e7eb;">
                    <div style="text-align: center; margin-bottom: 24px;">
                        <span style="font-size: 22px; font-weight: 800; color: #1B2B4B;">✈️ TripAI</span>
                    </div>
                    <h2 style="text-align: center; color: #1B2B4B; margin-bottom: 16px;">Redefinir sua senha</h2>
                    <p style="color: #6b7280; font-size: 14px; line-height: 1.6; text-align: center;">
                        Olá <strong>${user.name}</strong>, recebemos uma solicitação para redefinir a senha da sua conta.
                        Clique no botão abaixo para criar uma nova senha:
                    </p>
                    <div style="text-align: center; margin: 28px 0;">
                        <a href="${resetLink}" style="display: inline-block; background: #1B2B4B; color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 600; font-size: 14px;">
                            Redefinir Senha
                        </a>
                    </div>
                    <p style="color: #9ca3af; font-size: 12px; text-align: center; line-height: 1.5;">
                        Este link expira em <strong>1 hora</strong>.<br>
                        Se você não solicitou esta redefinição, ignore este email.
                    </p>
                </div>
            `,
        });

        console.log(`📧 Password reset email sent to ${email}`);

        res.json({
            message: 'Se o email estiver cadastrado, você receberá as instruções de recuperação.',
        });
    } catch (err) {
        console.error('Forgot password error:', err);
        res.status(500).json({ error: 'Erro ao enviar email de recuperação. Verifique as configurações.' });
    }
});

// POST /api/auth/reset-password
router.post('/reset-password', async (req, res) => {
    try {
        const { token, password } = req.body;

        if (!token || !password) {
            return res.status(400).json({ error: 'Token e nova senha são obrigatórios.' });
        }

        if (password.length < 6) {
            return res.status(400).json({ error: 'A senha deve ter pelo menos 6 caracteres.' });
        }

        const resetRecord = db.prepare(
            'SELECT * FROM password_resets WHERE token = ? AND used = 0'
        ).get(token);

        if (!resetRecord) {
            return res.status(400).json({ error: 'Token inválido ou já utilizado.' });
        }

        if (new Date(resetRecord.expires_at) < new Date()) {
            return res.status(400).json({ error: 'Token expirado. Solicite uma nova recuperação de senha.' });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hashedPassword, resetRecord.user_id);
        db.prepare('UPDATE password_resets SET used = 1 WHERE id = ?').run(resetRecord.id);

        console.log(`✅ Password reset successful for user ID ${resetRecord.user_id}`);

        res.json({ message: 'Senha redefinida com sucesso!' });
    } catch (err) {
        console.error('Reset password error:', err);
        res.status(500).json({ error: 'Erro interno do servidor.' });
    }
});

module.exports = router;

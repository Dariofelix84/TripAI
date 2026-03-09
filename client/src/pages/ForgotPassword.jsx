import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useToast } from '../contexts/ToastContext';
import api from '../services/api';
import './Auth.css';

export default function ForgotPassword() {
    const [email, setEmail] = useState('');
    const [loading, setLoading] = useState(false);
    const [sent, setSent] = useState(false);
    const [errors, setErrors] = useState({});
    const toast = useToast();

    const handleSubmit = async (e) => {
        e.preventDefault();
        const errs = {};
        if (!email.trim()) errs.email = 'Email é obrigatório.';
        if (Object.keys(errs).length) { setErrors(errs); return; }
        setErrors({});

        setLoading(true);
        try {
            await api.post('/auth/forgot-password', { email: email.trim() });
            setSent(true);
            toast.success('Instruções enviadas!');
        } catch (err) {
            toast.error(err.response?.data?.error || 'Erro ao solicitar recuperação.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="auth-page">
            <form className="auth-card" onSubmit={handleSubmit}>
                <div className="auth-card__logo">
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#1B2B4B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M17.8 19.2L16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z" />
                    </svg>
                    <span>TripAI</span>
                </div>

                <h1 className="auth-card__title">Recuperar Senha</h1>

                {!sent ? (
                    <>
                        <p className="auth-card__subtitle">
                            Informe seu email cadastrado e enviaremos instruções para redefinir sua senha.
                        </p>

                        <div className={`auth-field ${errors.email ? 'auth-field--error' : ''}`}>
                            <label className="label-uppercase">Email</label>
                            <input
                                type="email"
                                placeholder="seu@email.com"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                            />
                            {errors.email && <span className="auth-field__error">{errors.email}</span>}
                        </div>

                        <button type="submit" className="btn-navy auth-card__btn" disabled={loading}>
                            {loading ? <><span className="spinner-sm" /> Enviando...</> : 'Enviar'}
                        </button>
                    </>
                ) : (
                    <div className="auth-card__info">
                        <div className="auth-card__info-icon">
                            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="9 11 12 14 22 4" />
                                <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
                            </svg>
                        </div>
                        <p className="auth-card__info-title">Verifique seu email</p>
                        <p className="auth-card__info-text">
                            Se o email <strong>{email}</strong> estiver cadastrado, você receberá um email com as instruções de recuperação.
                        </p>
                    </div>
                )}

                <p className="auth-card__link">
                    <Link to="/login">← Voltar ao login</Link>
                </p>
            </form>
        </div>
    );
}

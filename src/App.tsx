// RUTA: src/App.tsx

import React, { useState, useEffect, Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { signOut } from 'firebase/auth';
import { onMessage, type MessagePayload } from "firebase/messaging";
import { auth, messaging } from '@/Firebase/config.js';
import { useAuth } from '@/context/AuthContext.tsx';
import { useReportView } from '@/context/ReportViewContext.jsx';
import { useInvite } from '@/context/InviteContext.tsx';
import LoginScreen from '@/Pages/LoginScreen.jsx';
import SecurityLockScreen from '@/Components/SecurityLockScreen.tsx';
import LoadingSpinner from '@/Components/LoadingSpinner.jsx';
import InAppNotification from '@/Components/InAppNotification.jsx';
import ReportDetailModalController from '@/Components/ReportDetailModalController.tsx';
import RouteInviteModal from '@/Components/RouteInviteModal.tsx';
import ErrorBoundary from '@/Components/ErrorBoundary.jsx';
import ImpersonationBanner from '@/Components/ImpersonationBanner.jsx';
import InstalarApp from '@/Components/InstalarApp.jsx';
import { LogOut, Lock, RefreshCw } from 'lucide-react';
import { useAppUpdate } from '@/hooks/useAppUpdate.js';

// Cada rol usa EXACTAMENTE uno de estos layouts — cargarlos con lazy() evita
// que, por ejemplo, un mercaderista tenga que descargar/parsear todo el
// árbol de ManagerLayout (recharts, leaflet, AdminPanel, Planner...) antes
// de ver su propia pantalla de inicio.
const ManagerLayout  = lazy(() => import('@/Pages/ManagerLayout.jsx'));
const VendedorLayout = lazy(() => import('@/Pages/VendedorLayout.jsx'));
const AppShell       = lazy(() => import('@/Pages/AppShell.jsx'));
const KromaShell     = lazy(() => import('@/Kroma/KromaShell.jsx'));
const AdministracionLayout = lazy(() => import('@/Pages/AdministracionLayout.jsx'));

interface AppNotification {
  title: string;
  body: string;
}

const AppLayout: React.FC = () => {
    const { user, role, loading, isAccountSuspended } = useAuth();
    const [isSecurityLocked, setIsSecurityLocked] = useState<boolean>(true);
    const [entradaAgenda, setEntradaAgenda] = useState<boolean | null>(null);
    // ✅ Se trae la lógica del modal aquí
    const { inviteId, setInviteId } = useInvite();
    
    useEffect(() => {
        if (!loading) {
            if ((role === 'merchandiser' || role === 'produccion')) {
                setIsSecurityLocked(true);
            } else {
                setIsSecurityLocked(false);
            }
        }
    }, [loading, role]);


    if (loading) {
        return <div className="flex justify-center items-center h-screen bg-slate-100"><LoadingSpinner /></div>;
    }

    if (!user) {
        return <LoginScreen onEntradaAgenda={setEntradaAgenda} />;
    }

    if (isAccountSuspended) {
        return (
            <div className="flex flex-col items-center justify-center h-screen bg-slate-100 p-6">
                <div className="bg-white rounded-xl shadow-lg p-8 max-w-sm w-full text-center space-y-4">
                    <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto">
                        <Lock size={32} className="text-red-500" />
                    </div>
                    <h2 className="text-2xl font-bold text-slate-800">Cuenta Suspendida</h2>
                    <p className="text-slate-500 text-sm">Tu cuenta ha sido desactivada temporalmente. Contacta con el administrador del sistema para reactivarla.</p>
                    <button
                        onClick={() => signOut(auth)}
                        className="w-full bg-red-500 text-white font-bold py-3 px-6 rounded-lg hover:bg-red-600 transition-colors flex items-center justify-center gap-2"
                    >
                        <LogOut size={18} />
                        Cerrar Sesión
                    </button>
                </div>
            </div>
        );
    }
    
    // El modal de invitación ahora se renderiza aquí, asegurando que el usuario ya está autenticado.
    const renderAppContent = () => {
        if (role === 'master') {
            return <ManagerLayout user={user} role={role} onLogout={() => signOut(auth)} />;
        }
        // 'director' se fusionó en 'gerencia' (fusión total con edición). Cualquier
        // usuario 'director' que aún no esté migrado entra con la experiencia de
        // gerencia (acceso completo, ya no solo-lectura).
        if (role === 'sales_manager' || role === 'gerencia' || role === 'director') {
            return <ManagerLayout user={user} role="gerencia" onLogout={() => signOut(auth)} />;
        }
        if (role === 'vendedor') {
            return <VendedorLayout key={user.uid} user={user} entradaAgenda={entradaAgenda} onLogout={() => {
                setEntradaAgenda(null);
                return signOut(auth);
            }} />;
        }
        if (role === 'administrador') {
            return <AdministracionLayout user={user} onLogout={() => signOut(auth)} />;
        }
        if (role === 'produccion' || role === 'kroma_owner' || role === 'kroma_admin' || role === 'kroma_gerencial' || role === 'kroma_operario') {
            return <KromaShell onExitKroma={() => signOut(auth)} />;
        }
        if (role === 'merchandiser') {
            return <AppShell user={user} role={role} onLogout={() => signOut(auth)} />;
        }
        if (role === 'sin-lectura') {
            // La cuenta entró pero el perfil no se pudo leer (señal lenta o
            // caída). No es falta de rol: se dice y se ofrece reintentar.
            return (
                <div className="flex flex-col items-center justify-center h-screen bg-slate-950 gap-5 p-6">
                    <div className="text-center max-w-sm space-y-2">
                        <p className="text-slate-300 font-semibold">Entraste bien, pero no pudimos leer tu perfil.</p>
                        <p className="text-slate-500 text-sm">Suele ser la señal. Revisa la conexión y toca Reintentar.</p>
                        <p className="text-slate-400 text-xs">Cuenta: <span className="text-slate-200">{user?.email || '—'}</span></p>
                    </div>
                    <button
                        onClick={() => { try { window.location.reload(); } catch { /* nada */ } }}
                        className="flex items-center gap-2 bg-emerald-600 text-white font-semibold py-2.5 px-5 rounded-lg hover:bg-emerald-500 transition-colors"
                    >
                        <RefreshCw size={16} /> Reintentar
                    </button>
                    <button
                        onClick={() => signOut(auth)}
                        className="flex items-center gap-2 bg-slate-800 text-slate-300 font-semibold py-2.5 px-5 rounded-lg hover:bg-slate-700 transition-colors"
                    >
                        <LogOut size={16} /> Cerrar Sesión
                    </button>
                </div>
            );
        }
        return (
            // La contraseña era correcta: la persona ENTRÓ. Lo que falta es su
            // rol. Decirle solo "rol no reconocido" la deja sin nada que hacer
            // y al administrador sin nada con qué arreglarlo, así que se
            // muestran los dos datos que resuelven el caso en un minuto: con
            // qué cuenta entró y qué rol tiene hoy (o si no tiene ninguno).
            <div className="flex flex-col items-center justify-center h-screen bg-slate-950 gap-5 p-6">
                <div className="text-center max-w-sm space-y-2">
                    <p className="text-slate-300 font-semibold">Entraste bien, pero tu cuenta todavía no tiene un rol asignado.</p>
                    <p className="text-slate-500 text-sm">
                        Pásale estos datos al administrador para que te lo asigne:
                    </p>
                    <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 text-left space-y-1">
                        <p className="text-slate-400 text-xs">Cuenta: <span className="text-slate-200">{user?.email || '—'}</span></p>
                        <p className="text-slate-400 text-xs">Rol actual: <span className="text-slate-200">{role && role !== 'no-role' ? String(role) : 'sin perfil en GK'}</span></p>
                    </div>
                </div>
                <button
                    onClick={() => { try { window.location.reload(); } catch { /* nada */ } }}
                    className="flex items-center gap-2 bg-emerald-600 text-white font-semibold py-2.5 px-5 rounded-lg hover:bg-emerald-500 transition-colors"
                >
                    <RefreshCw size={16} /> Ya me lo asignaron: reintentar
                </button>
                <button
                    onClick={() => signOut(auth)}
                    className="flex items-center gap-2 bg-slate-800 text-slate-300 font-semibold py-2.5 px-5 rounded-lg hover:bg-slate-700 transition-colors"
                >
                    <LogOut size={16} /> Cerrar Sesión
                </button>
            </div>
        );
    };

    // 'produccion' (la cuenta compartida de Kroma, de Lacteoca o de cualquier
    // empresa nueva) ya NO pasa por este candado: el PIN de 4 dígitos de la
    // empresa (loginConPinEmpresa) cumple exactamente ese rol antes de
    // autenticar. Mantenerlo aquí además era un bug para empresas nuevas —
    // el PIN de abajo está fijo a "2025" (el de Lacteoca) sin importar la
    // empresa. 'merchandiser' no cambia: sigue siendo su candado de
    // dispositivo compartido de siempre.
    if (isSecurityLocked && role === 'merchandiser') {
        return <SecurityLockScreen onUnlock={() => setIsSecurityLocked(false)} role={role as string} />;
    }
    
    return (
        <>
            <ImpersonationBanner />
            {inviteId && (
                <RouteInviteModal
                    inviteId={inviteId}
                    onClose={() => setInviteId(null)}
                />
            )}
            <ErrorBoundary key={user?.uid || 'anon'}>
                <Suspense fallback={<SuspenseFallbackConEscape />}>
                    {renderAppContent()}
                </Suspense>
            </ErrorBoundary>
        </>
    );
};


// Aviso de VERSIÓN NUEVA: la app es de una sola página, así que sigue corriendo
// el código con el que se abrió aunque se publique una actualización. Sin este
// aviso, el usuario reporta que "no aparece" algo que sí está desplegado.
const ActualizacionDisponible: React.FC = () => {
    const { hayNueva, actualizar } = useAppUpdate();
    if (!hayNueva) return null;
    return (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[200] w-[min(92vw,420px)]
                        flex items-center gap-3 bg-slate-900 text-white border border-slate-700
                        rounded-2xl shadow-2xl px-4 py-3">
            <RefreshCw size={18} className="text-emerald-400 shrink-0" />
            <div className="flex-1 min-w-0">
                <p className="text-sm font-bold leading-snug">Hay una versión nueva de GK</p>
                <p className="text-xs text-slate-400 leading-snug">Actualiza para ver los últimos cambios.</p>
            </div>
            <button onClick={actualizar}
                className="shrink-0 bg-emerald-500 hover:bg-emerald-400 text-white text-sm font-black px-4 py-2 rounded-xl">
                Actualizar
            </button>
        </div>
    );
};

// Fallback de Suspense con ESCAPE: si la descarga del módulo (chunk lazy) se
// cuelga en red móvil (nunca rechaza → el ErrorBoundary no se entera), a los
// 20s se ofrece "Reintentar" que recarga la app. Evita el spinner oscuro
// eterno reportado en Android.
const SuspenseFallbackConEscape: React.FC = () => {
    const [stuck, setStuck] = useState(false);
    useEffect(() => {
        const t = setTimeout(() => setStuck(true), 20000);
        return () => clearTimeout(t);
    }, []);
    return (
        <div className="flex flex-col justify-center items-center gap-5 h-screen bg-slate-950">
            <LoadingSpinner />
            {stuck && (
                <div className="text-center px-6">
                    <p className="text-slate-400 text-sm mb-3">La conexión está lenta y no terminó de cargar.</p>
                    <button
                        onClick={() => window.location.reload()}
                        className="bg-emerald-500 text-white font-bold px-5 py-2.5 rounded-lg"
                    >
                        Reintentar
                    </button>
                </div>
            )}
        </div>
    );
};

const GlobalReportModal: React.FC = () => {
    const { viewedReportId, setViewedReportId } = useReportView();
    if (!viewedReportId) return null;
    return <ReportDetailModalController reportId={viewedReportId} onClose={() => setViewedReportId(null)} />;
};


const App: React.FC = () => {
    const [activeNotification, setActiveNotification] = useState<AppNotification | null>(null);
    const { setInviteId } = useInvite();

    // La lógica para leer la URL se mantiene aquí, se ejecuta al inicio
    useEffect(() => {
        const urlParams = new URLSearchParams(window.location.search);
        const routeInviteId = urlParams.get('routeId');

        if (routeInviteId) {
            setInviteId(routeInviteId);
            window.history.replaceState({}, document.title, window.location.pathname);
        }
    }, [setInviteId]);

    useEffect(() => {
        if (messaging) {
            const unsubscribe = onMessage(messaging, (payload: MessagePayload) => {
                if (payload.notification) {
                    setActiveNotification({
                        title: payload.notification.title || "Nueva Notificación",
                        body: payload.notification.body || "Has recibido un nuevo mensaje.",
                    });
                }
            });
            return () => unsubscribe();
        }
    }, []);

    return (
        <Router>
            <ActualizacionDisponible />
            <InstalarApp />
            <InAppNotification
                notification={activeNotification}
                onDismiss={() => setActiveNotification(null)}
            />
            <GlobalReportModal />
            <Routes>
                <Route path="*" element={<AppLayout />} />
            </Routes>
        </Router>
    );
}

export default App;
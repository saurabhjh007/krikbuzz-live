import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { LoadingState } from './LoadingState';

export function ProtectedRoute({ children, requireAdmin = false }) {
  const { isAuthenticated, isAdmin, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-12">
        <LoadingState label="Checking session..." />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (requireAdmin && !isAdmin) {
    return (
      <div className="mx-auto w-full max-w-xl px-4 py-16">
        <div className="surface-card space-y-2 p-8 text-center">
          <h2 className="text-xl font-bold text-[#F8FAFC]">Admin Access Required</h2>
          <p className="text-sm text-[#94A3B8]">
            You do not have permission to access simulator administration controls.
          </p>
        </div>
      </div>
    );
  }

  return children;
}

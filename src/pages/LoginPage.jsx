import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import logoUrl from '../logo.png';
import { LogIn } from 'lucide-react';
import { Notice, Spinner } from '../components/ui.jsx';
import RoadMark from '../components/RoadMark.jsx';

export default function LoginPage() {
  const { login, expiredMessage } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async () => {
    setLoading(true);
    setError('');
    const result = await login();
    setLoading(false);
    if (result.success) {
      navigate('/');
    } else {
      setError(result.error || 'Bejelentkezési hiba');
    }
  };

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(440px,46%)]">
      <div className="relative overflow-hidden">
        <RoadMark className="absolute inset-0 h-full w-full" />
      </div>

      <div className="flex flex-col justify-between overflow-y-auto px-14 py-12">
        <div className="flex items-center gap-4">
          <img src={logoUrl} alt="SCKK logó" draggable={false} className="h-20 w-20 object-contain" />
          <div>
            <h1 className="font-display text-2xl font-semibold">SCKK Manager</h1>
            <p className="text-sm text-muted">Taxi & Fuvar Kezelőrendszer</p>
          </div>
        </div>

        <div className="max-w-sm py-10">
          <h2 className="heading">Bejelentkezés</h2>
          <p className="mb-6 mt-2 text-base text-soft">
            Jelentkezz be a Discord fiókoddon keresztül. Megnyílik a böngésző, ahol engedélyezheted a hozzáférést.
          </p>

          {(error || expiredMessage) && <Notice tone="bad" className="mb-4">{error || expiredMessage}</Notice>}

          <button onClick={handleLogin} disabled={loading} className="btn btn-primary btn-lg w-full">
            {loading ? (
              <>
                <Spinner size={18} />
                Bejelentkezés folyamatban...
              </>
            ) : (
              <>
                <LogIn size={18} />
                Bejelentkezés Discorddal
              </>
            )}
          </button>
        </div>

        <p className="max-w-sm text-xs text-muted">
          Csak SCKK tagok léphetnek be. Ha problémád van, keresd az Igazgatót.
        </p>
      </div>
    </div>
  );
}

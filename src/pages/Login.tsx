import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { login } from "../services/authService";
import { usePageTitle } from "../lib/usePageTitle";

export default function Login() {
  usePageTitle("Connexion");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const navigate = useNavigate();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    try {
      await login(identifier, password);
      navigate("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Connexion impossible");
    }
  };

  const field = "w-full p-3 rounded bg-[var(--bg-900)] border border-[var(--bg-400)] text-white";

  return (
    <main id="contenu" tabIndex={-1} className="min-h-dvh flex items-center justify-center bg-[var(--bg-900)] p-4">
      <form onSubmit={handleLogin} className="bg-[var(--bg-800)] p-6 sm:p-8 rounded-xl w-full max-w-sm space-y-4">
        <div className="flex items-center gap-3">
          <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" className="h-10 w-10" />
          <h1 className="text-white text-2xl font-bold">Connexion</h1>
        </div>

        <div>
          <label htmlFor="identifier" className="block text-gray-300 text-sm mb-1">
            Email ou pseudo
          </label>
          <input
            id="identifier"
            type="text"
            autoComplete="username"
            className={field}
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            required
          />
        </div>

        <div>
          <label htmlFor="password" className="block text-gray-300 text-sm mb-1">
            Mot de passe
          </label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            className={field}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>

        {error && (
          <p role="alert" className="text-red-200 text-sm">
            {error}
          </p>
        )}

        <button type="submit" className="w-full bg-blue-600 hover:bg-blue-700 text-white p-3 rounded transition">
          Se connecter
        </button>
      </form>
    </main>
  );
}

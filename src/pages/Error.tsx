import React, { useState } from 'react';
import { Header } from '../components/ui/Header';
import { Footer } from '../components/ui/Footer';
import { useNavigate } from 'react-router-dom';
import Sidebar from '../components/ui/Sidebar';
import { usePageTitle } from '../lib/usePageTitle';

interface ErrorPProps {
    code: number;
    message: string;
    showHomeButton?: boolean; // Option pour afficher un bouton "Retour à l'accueil"
}

const errorMessages: Record<number, string> = {
    404: 'Page non trouvée',
    403: 'Accès interdit',
    500: 'Erreur interne du serveur',
    401: 'Non autorisé (veuillez vous connecter)',
};

// Couleurs lisibles (≥ 4,5:1) sur le fond de page
const errorColors: Record<number, string> = {
    404: 'text-blue-300',
    403: 'text-yellow-400',
    401: 'text-yellow-400',
    500: 'text-red-200',
};

const ErrorP: React.FC<ErrorPProps> = ({
    code,
    message,
    showHomeButton = true,
}) => {
    usePageTitle(`Erreur ${code}`);
    const navigate = useNavigate();
    const [sidebarOpen, setSidebarOpen] = useState(false);

    // Utiliser le message par défaut si aucun message personnalisé n'est fourni
    const displayMessage = message || errorMessages[code] || 'Une erreur est survenue';

    return (
        <div className="min-h-dvh flex flex-col bg-[var(--bg-900)]">
            <Header page="Erreur" user={null} sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />
            <div className="flex flex-1 overflow-hidden">
                <Sidebar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />
                <main id="contenu" tabIndex={-1} className="flex min-w-0 flex-1 flex-col items-center justify-center p-4 text-center">
                    <h1 className={`text-6xl font-bold mb-4 ${errorColors[code] ?? 'text-white'}`}>
                        <span className="sr-only">Erreur </span>
                        {code}
                    </h1>

                    <p className="text-white text-lg mb-6 max-w-md">{displayMessage}</p>

                    <div className="flex flex-wrap justify-center gap-4">
                        <button
                            type="button"
                            onClick={() => navigate(-1)}
                            className="px-4 py-2 bg-gray-500 text-white rounded hover:bg-gray-600 transition"
                        >
                            Retour
                        </button>
                        {showHomeButton && (
                            <button
                                type="button"
                                onClick={() => navigate('/')}
                                className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition"
                            >
                                Retour à l'accueil
                            </button>
                        )}
                    </div>
                </main>
            </div>
            <Footer />
        </div>
    );
};

export default ErrorP;

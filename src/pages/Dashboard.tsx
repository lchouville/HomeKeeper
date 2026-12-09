import { useEffect, useState } from "react";
import { Footer } from "../components/ui/Footer";
import { Header } from "../components/ui/Header";
import { getCurrentUser } from "../services/authService";
import type { AuthUser } from "../services/authService";
import Sidebar from "../components/ui/Sidebar";
import { usePageTitle } from "../lib/usePageTitle";

function Dashboard() {
  usePageTitle("Tableau de bord");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    getCurrentUser().then(setUser);
  }, []);

  return (
    <div className="h-dvh flex flex-col">
      <Header page="Tableau de bord" user={user} sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

      <div className="flex flex-1 overflow-hidden">
        <Sidebar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

        <main id="contenu" tabIndex={-1} className="flex min-w-0 flex-1 flex-col bg-[var(--bg-900)] p-4 md:p-6 overflow-auto">
          <h1 className="text-white text-xl font-semibold">Tableau de bord</h1>
        </main>
      </div>

      <Footer />
    </div>
  );
}

export default Dashboard;

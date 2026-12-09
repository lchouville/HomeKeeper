import { lazy, Suspense, type ReactNode } from "react";
import { Routes, Route } from "react-router-dom";
import ProtectedRoute from "./components/security/ProtectedRoute";

// Chargement à la demande : chaque page est un morceau de JS séparé, téléchargé seulement quand on la visite
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Login = lazy(() => import("./pages/Login"));
const ErrorP = lazy(() => import("./pages/Error"));
const Stocks = lazy(() => import("./pages/Stocks"));
const Products = lazy(() => import("./pages/Products"));
const StockMonthly = lazy(() => import("./pages/StockMonthly"));
const Finance = lazy(() => import("./pages/Finance"));
const Envelopes = lazy(() => import("./pages/Envelopes"));
const Transactions = lazy(() => import("./pages/Transactions"));
const Placement = lazy(() => import("./pages/Placement"));
const Monthly = lazy(() => import("./pages/Monthly"));

const Private = ({ children }: { children: ReactNode }) => (
  <ProtectedRoute profile="user">{children}</ProtectedRoute>
);

function App() {
  return (
    <Suspense fallback={<p role="status" className="p-4 text-gray-300">Chargement…</p>}>
      <Routes>
        <Route path="/" element={<Private><Dashboard /></Private>} />
        <Route path="/login" element={<Login />} />
        <Route path="/stocks" element={<Private><Stocks /></Private>} />
        <Route path="/stocks/products" element={<Private><Products /></Private>} />
        <Route path="/stocks/monthly" element={<Private><StockMonthly /></Private>} />
        <Route path="/finance" element={<Private><Finance /></Private>} />
        <Route path="/finance/envelopes" element={<Private><Envelopes /></Private>} />
        <Route path="/finance/transactions" element={<Private><Transactions /></Private>} />
        <Route path="/finance/placement" element={<Private><Placement /></Private>} />
        <Route path="/finance/monthly" element={<Private><Monthly /></Private>} />
        <Route path="*" element={<ErrorP code={404} message="Page non trouvée" />} />
      </Routes>
    </Suspense>
  );
}

export default App;

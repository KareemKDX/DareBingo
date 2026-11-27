// All the routes (pages) in the app.
import { Routes, Route, Navigate } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import AdminRoute from './components/AdminRoute';
import Navbar from './components/Navbar';
import LoginPage from './pages/LoginPage';
import SignupPage from './pages/SignupPage';
import GamesPage from './pages/GamesPage';
import GamePage from './pages/GamePage';
import AdminPage from './pages/AdminPage';
import ManageGamePage from './pages/ManageGamePage';
import JoinPage from './pages/JoinPage';

function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />

      <Route
        path="/"
        element={
          <ProtectedRoute>
            <Navbar />
            <GamesPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/game/:gameId"
        element={
          <ProtectedRoute>
            <Navbar />
            <GamePage />
          </ProtectedRoute>
        }
      />
      {/* The page itself checks that you created the game (or are admin) */}
      <Route
        path="/game/:gameId/manage"
        element={
          <ProtectedRoute>
            <Navbar />
            <ManageGamePage />
          </ProtectedRoute>
        }
      />
      {/* Shared link: /join/K7MX4Q joins the game directly */}
      <Route
        path="/join/:code"
        element={
          <ProtectedRoute>
            <Navbar />
            <JoinPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/admin"
        element={
          <AdminRoute>
            <Navbar />
            <AdminPage />
          </AdminRoute>
        }
      />

      {/* Unknown address -> start page */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default App;

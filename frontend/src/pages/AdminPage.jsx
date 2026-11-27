// Admin overview: every game in the app, with code and creator.
// (Anyone can create games now – that happens on the start page.)
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../supabaseClient';

function AdminPage() {
  const [games, setGames] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    async function loadGames() {
      const { data, error } = await supabase
        .from('games')
        .select('id, name, status, join_code, created_at, creator:profiles!games_created_by_fkey (username)')
        .order('created_at', { ascending: false });

      if (error) {
        setErrorMessage('Kunde inte hämta spel: ' + error.message);
      } else {
        setGames(data);
      }
      setLoading(false);
    }

    loadGames();
  }, []);

  return (
    <div className="page">
      <h1>Admin</h1>

      {errorMessage && <p className="error">{errorMessage}</p>}

      <div className="section">
        <h2>Alla spel ({games.length})</h2>
        {loading && <p className="center-text">Laddar...</p>}
        {!loading && games.length === 0 && <p className="center-text">Inga spel ännu.</p>}
        <ul className="game-list">
          {games.map(function (game) {
            return (
              <li key={game.id}>
                <Link to={'/game/' + game.id + '/manage'} className="game-list-item">
                  <span>
                    {game.name}
                    <span className="game-list-owner">
                      {game.join_code} · {game.creator ? game.creator.username : 'admin'}
                    </span>
                  </span>
                  {game.status === 'active' ? (
                    <span className="badge badge-active">Pågår</span>
                  ) : (
                    <span className="badge badge-finished">Avslutat</span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

export default AdminPage;

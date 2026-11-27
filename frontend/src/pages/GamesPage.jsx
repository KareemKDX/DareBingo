// Start page: join a game with a code, create a new game,
// and see the games you are part of.
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import { useAuth } from '../AuthContext';
import { cleanCode, gameErrorMessage, CODE_LENGTH } from '../gameCode';

function GamesPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [games, setGames] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  // Join form
  const [code, setCode] = useState('');
  const [joinError, setJoinError] = useState('');
  const [isJoining, setIsJoining] = useState(false);

  // Create form
  const [newGameName, setNewGameName] = useState('');
  const [createError, setCreateError] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    // Only the games I am a member of (and not removed from)
    async function loadGames() {
      const { data, error } = await supabase
        .from('game_members')
        .select('games (id, name, status, created_by, created_at)')
        .eq('user_id', user.id)
        .is('removed_at', null);

      if (error) {
        setErrorMessage('Kunde inte hämta spel: ' + error.message);
      } else {
        const myGames = [];
        for (const row of data) {
          if (row.games) {
            myGames.push(row.games);
          }
        }
        // Newest first
        myGames.sort(function (a, b) {
          return b.created_at.localeCompare(a.created_at);
        });
        setGames(myGames);
      }
      setLoading(false);
    }

    loadGames();
  }, [user.id]);

  async function handleJoin(event) {
    event.preventDefault();
    setJoinError('');

    if (code.length !== CODE_LENGTH) {
      setJoinError('Koden ska vara ' + CODE_LENGTH + ' tecken.');
      return;
    }

    setIsJoining(true);
    const { data, error } = await supabase.rpc('join_game', { wanted_code: code });
    setIsJoining(false);

    if (error) {
      setJoinError(gameErrorMessage(error));
      return;
    }

    navigate('/game/' + data);
  }

  async function handleCreate(event) {
    event.preventDefault();
    setCreateError('');

    const name = newGameName.trim();
    if (name === '') {
      setCreateError('Skriv ett namn på spelet.');
      return;
    }

    setIsCreating(true);
    const { data, error } = await supabase.rpc('create_game', { game_name: name });
    setIsCreating(false);

    if (error) {
      setCreateError(gameErrorMessage(error));
      return;
    }

    // Go straight to the new game to add cards (the code is shown there)
    navigate('/game/' + data.id + '/manage');
  }

  return (
    <div className="page">
      <div className="section">
        <h2>Gå med i ett spel</h2>
        <form onSubmit={handleJoin} className="form">
          <label>
            Skriv in koden du fått för att gå med
            <input
              type="text"
              className="join-code-input"
              placeholder="T.ex. K7MX4Q"
              value={code}
              onChange={(event) => setCode(cleanCode(event.target.value))}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck="false"
              maxLength={CODE_LENGTH}
            />
          </label>
          {joinError && <p className="error">{joinError}</p>}
          <button type="submit" className="button-primary" disabled={isJoining}>
            {isJoining ? 'Går med...' : 'Gå med'}
          </button>
        </form>
      </div>

      <div className="section">
        <h2>Skapa nytt spel</h2>
        <form onSubmit={handleCreate} className="form">
          <input
            type="text"
            placeholder="Namn på spelet"
            value={newGameName}
            onChange={(event) => setNewGameName(event.target.value)}
            maxLength={80}
          />
          {createError && <p className="error">{createError}</p>}
          <button type="submit" className="button-primary" disabled={isCreating}>
            {isCreating ? 'Skapar...' : 'Skapa spel'}
          </button>
        </form>
      </div>

      <h1>Mina spel</h1>

      {errorMessage && <p className="error">{errorMessage}</p>}

      {loading && <p className="center-text">Laddar spel...</p>}

      {!loading && games.length === 0 && !errorMessage && (
        <p className="center-text">Du är inte med i några spel än. Skapa ett eller gå med med en kod!</p>
      )}

      <ul className="game-list">
        {games.map(function (game) {
          return (
            <li key={game.id}>
              <Link to={'/game/' + game.id} className="game-list-item">
                <span>
                  {game.name}
                  {game.created_by === user.id && <span className="game-list-owner">Du skapade</span>}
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
  );
}

export default GamesPage;

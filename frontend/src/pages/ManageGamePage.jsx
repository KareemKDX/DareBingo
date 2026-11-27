// Manage one game (for the person who created it, or an admin):
// share the code, add/edit/delete cards, remove players,
// finish, reset or delete the game.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import { useAuth } from '../AuthContext';
import JoinCodeBox from '../components/JoinCodeBox';
import { gameErrorMessage } from '../gameCode';

function ManageGamePage() {
  const { gameId } = useParams();
  const navigate = useNavigate();
  const { user, isAdmin } = useAuth();

  const [game, setGame] = useState(null);
  const [challenges, setChallenges] = useState([]);
  const [players, setPlayers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [infoMessage, setInfoMessage] = useState('');

  // Form for a new card
  const [newText, setNewText] = useState('');
  const [newPoints, setNewPoints] = useState(1);

  // Which card is being edited right now (and its values)
  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState('');
  const [editPoints, setEditPoints] = useState(1);

  async function loadGame() {
    const { data, error } = await supabase
      .from('games')
      .select('id, name, status, join_code, created_by')
      .eq('id', gameId)
      .maybeSingle();

    if (error) {
      setErrorMessage('Kunde inte hämta spelet: ' + error.message);
      return;
    }
    setGame(data);
  }

  async function loadChallenges() {
    const { data, error } = await supabase
      .from('challenges')
      .select('id, text, points')
      .eq('game_id', gameId)
      .order('created_at', { ascending: true });

    if (error) {
      setErrorMessage('Kunde inte hämta korten: ' + error.message);
      return;
    }
    setChallenges(data);
  }

  async function loadPlayers() {
    const { data, error } = await supabase
      .from('game_members')
      .select('user_id, joined_at, removed_at, profiles (username)')
      .eq('game_id', gameId)
      .order('joined_at', { ascending: true });

    if (error) {
      setErrorMessage('Kunde inte hämta spelarna: ' + error.message);
      return;
    }
    setPlayers(data);
  }

  useEffect(() => {
    async function loadEverything() {
      setLoading(true);
      await loadGame();
      await loadChallenges();
      await loadPlayers();
      setLoading(false);
    }

    loadEverything();
  }, [gameId]);

  function clearMessages() {
    setErrorMessage('');
    setInfoMessage('');
  }

  // ---------- Cards ----------

  async function handleAddChallenge(event) {
    event.preventDefault();
    clearMessages();

    const text = newText.trim();
    const points = parseInt(newPoints, 10);

    if (text === '') {
      setErrorMessage('Skriv en text för kortet.');
      return;
    }
    if (isNaN(points) || points < 0) {
      setErrorMessage('Poängen måste vara 0 eller mer.');
      return;
    }

    const { error } = await supabase.from('challenges').insert({
      game_id: gameId,
      text: text,
      points: points,
    });

    if (error) {
      setErrorMessage('Kunde inte lägga till kort: ' + error.message);
      return;
    }

    setNewText('');
    setNewPoints(1);
    loadChallenges();
  }

  function startEditing(challenge) {
    setEditingId(challenge.id);
    setEditText(challenge.text);
    setEditPoints(challenge.points);
  }

  function cancelEditing() {
    setEditingId(null);
  }

  async function handleSaveEdit(challengeId) {
    clearMessages();

    const text = editText.trim();
    const points = parseInt(editPoints, 10);

    if (text === '') {
      setErrorMessage('Texten får inte vara tom.');
      return;
    }
    if (isNaN(points) || points < 0) {
      setErrorMessage('Poängen måste vara 0 eller mer.');
      return;
    }

    const { error } = await supabase
      .from('challenges')
      .update({ text: text, points: points })
      .eq('id', challengeId);

    if (error) {
      setErrorMessage('Kunde inte spara: ' + error.message);
      return;
    }

    setEditingId(null);
    loadChallenges();
  }

  async function handleDeleteChallenge(challenge) {
    clearMessages();

    const sure = window.confirm('Ta bort kortet "' + challenge.text + '"? Spelarnas poäng för kortet försvinner.');
    if (!sure) {
      return;
    }

    const { error } = await supabase.from('challenges').delete().eq('id', challenge.id);

    if (error) {
      setErrorMessage('Kunde inte ta bort: ' + error.message);
      return;
    }

    loadChallenges();
  }

  // ---------- Players ----------

  async function handleRemovePlayer(player) {
    clearMessages();

    const sure = window.confirm(
      'Ta bort ' + player.profiles.username + ' från spelet? Deras poäng raderas och de kan inte gå med igen med koden.'
    );
    if (!sure) {
      return;
    }

    const { error } = await supabase.rpc('remove_player', {
      target_game: gameId,
      target_user: player.user_id,
    });

    if (error) {
      setErrorMessage(gameErrorMessage(error));
      return;
    }

    setInfoMessage(player.profiles.username + ' är borttagen.');
    loadPlayers();
  }

  async function handleRestorePlayer(player) {
    clearMessages();

    const { error } = await supabase.rpc('restore_player', {
      target_game: gameId,
      target_user: player.user_id,
    });

    if (error) {
      setErrorMessage(gameErrorMessage(error));
      return;
    }

    setInfoMessage(player.profiles.username + ' är tillbaka i spelet.');
    loadPlayers();
  }

  // ---------- Game actions ----------

  async function handleFinishGame() {
    clearMessages();

    const sure = window.confirm('Avsluta spelet? Korten låses och vinnaren visas.');
    if (!sure) {
      return;
    }

    const { error } = await supabase.from('games').update({ status: 'finished' }).eq('id', gameId);

    if (error) {
      setErrorMessage('Kunde inte avsluta: ' + error.message);
      return;
    }

    setInfoMessage('Spelet är avslutat.');
    loadGame();
  }

  async function handleResetGame() {
    clearMessages();

    const sure = window.confirm('Resetta spelet? ALLA spelares poäng raderas och spelet startar om.');
    if (!sure) {
      return;
    }

    // 1. Delete all completions for this game
    const deleteResult = await supabase.from('completions').delete().eq('game_id', gameId);

    if (deleteResult.error) {
      setErrorMessage('Kunde inte radera poängen: ' + deleteResult.error.message);
      return;
    }

    // 2. Set the game to active again
    const updateResult = await supabase.from('games').update({ status: 'active' }).eq('id', gameId);

    if (updateResult.error) {
      setErrorMessage('Kunde inte starta om spelet: ' + updateResult.error.message);
      return;
    }

    setInfoMessage('Spelet är resettat och igång igen.');
    loadGame();
  }

  async function handleDeleteGame() {
    clearMessages();

    const sure = window.confirm('Ta bort hela spelet "' + game.name + '" med alla kort och poäng? Detta går inte att ångra.');
    if (!sure) {
      return;
    }

    const { error } = await supabase.from('games').delete().eq('id', gameId);

    if (error) {
      setErrorMessage('Kunde inte ta bort spelet: ' + error.message);
      return;
    }

    navigate('/');
  }

  // ---------- Render ----------

  if (loading) {
    return <p className="center-text">Laddar...</p>;
  }

  if (!game) {
    return (
      <div className="page">
        <p className="center-text">Spelet finns inte.</p>
        <p className="center-text">
          <Link to="/">Tillbaka till startsidan</Link>
        </p>
      </div>
    );
  }

  // Only the creator (or an admin) may manage the game.
  // (The real protection is RLS in the database – this just hides the UI.)
  if (game.created_by !== user.id && !isAdmin) {
    return (
      <div className="page">
        <p className="center-text">Bara den som skapade spelet kan hantera det.</p>
        <p className="center-text">
          <Link to={'/game/' + gameId}>Tillbaka till spelet</Link>
        </p>
      </div>
    );
  }

  const activePlayers = players.filter(function (player) {
    return player.removed_at === null;
  });

  return (
    <div className="page">
      <p>
        <Link to={'/game/' + gameId}>← Tillbaka till spelet</Link>
      </p>

      <div className="game-header">
        <h1>{game.name}</h1>
        {game.status === 'active' ? (
          <span className="badge badge-active">Pågår</span>
        ) : (
          <span className="badge badge-finished">Avslutat</span>
        )}
      </div>

      {errorMessage && <p className="error">{errorMessage}</p>}
      {infoMessage && <p className="info">{infoMessage}</p>}

      <JoinCodeBox code={game.join_code} />

      <div className="section">
        <h2>Spelet</h2>
        <div className="admin-buttons">
          {game.status === 'active' && (
            <button className="button-primary" onClick={handleFinishGame}>
              Avsluta spel
            </button>
          )}
          <button className="button-danger" onClick={handleResetGame}>
            Resetta spel
          </button>
          <button className="button-danger" onClick={handleDeleteGame}>
            Ta bort spel
          </button>
        </div>
      </div>

      <div className="section">
        <h2>Lägg till kort</h2>
        <form onSubmit={handleAddChallenge} className="form">
          <input
            type="text"
            placeholder='T.ex. "Ta ett foto med kaptenen"'
            value={newText}
            onChange={(event) => setNewText(event.target.value)}
          />
          <div className="admin-challenge-row">
            <input
              type="number"
              className="points-input"
              min="0"
              value={newPoints}
              onChange={(event) => setNewPoints(event.target.value)}
            />
            <button type="submit" className="button-primary">
              Lägg till
            </button>
          </div>
        </form>
      </div>

      <div className="section">
        <h2>Kort ({challenges.length})</h2>
        {challenges.length === 0 && <p className="center-text">Inga kort ännu.</p>}

        {challenges.map(function (challenge) {
          // Edit mode for this card
          if (editingId === challenge.id) {
            return (
              <div key={challenge.id} className="admin-challenge">
                <input
                  type="text"
                  value={editText}
                  onChange={(event) => setEditText(event.target.value)}
                />
                <div className="admin-challenge-row">
                  <input
                    type="number"
                    className="points-input"
                    min="0"
                    value={editPoints}
                    onChange={(event) => setEditPoints(event.target.value)}
                  />
                  <button className="button-primary" onClick={() => handleSaveEdit(challenge.id)}>
                    Spara
                  </button>
                  <button className="button-secondary" onClick={cancelEditing}>
                    Avbryt
                  </button>
                </div>
              </div>
            );
          }

          // Normal view
          return (
            <div key={challenge.id} className="admin-challenge">
              <div>
                <strong>{challenge.text}</strong> – {challenge.points} p
              </div>
              <div className="admin-challenge-row">
                <button className="button-secondary" onClick={() => startEditing(challenge)}>
                  Redigera
                </button>
                <button className="button-danger" onClick={() => handleDeleteChallenge(challenge)}>
                  Ta bort
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="section">
        <h2>Spelare ({activePlayers.length})</h2>
        {players.length === 0 && <p className="center-text">Inga spelare ännu. Dela koden!</p>}

        {players.map(function (player) {
          const isOwner = player.user_id === game.created_by;
          const isRemoved = player.removed_at !== null;

          return (
            <div key={player.user_id} className={isRemoved ? 'player-row player-removed' : 'player-row'}>
              <span className="player-name">
                {player.profiles ? player.profiles.username : 'Okänd'}
                {isOwner && <span className="player-tag">Skapare</span>}
                {isRemoved && <span className="player-tag">Borttagen</span>}
              </span>
              {!isOwner && !isRemoved && (
                <button className="button-danger button-compact" onClick={() => handleRemovePlayer(player)}>
                  Ta bort
                </button>
              )}
              {isRemoved && (
                <button className="button-secondary button-compact" onClick={() => handleRestorePlayer(player)}>
                  Släpp in igen
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default ManageGamePage;

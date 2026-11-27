// Opened from a shared link like /join/K7MX4Q.
// Joins the game automatically and goes straight into it.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import { cleanCode, gameErrorMessage } from '../gameCode';

function JoinPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function join() {
      const { data, error } = await supabase.rpc('join_game', { wanted_code: cleanCode(code) });

      if (cancelled) {
        return;
      }
      if (error) {
        setErrorMessage(gameErrorMessage(error));
        return;
      }
      navigate('/game/' + data, { replace: true });
    }

    join();

    return function () {
      cancelled = true;
    };
  }, [code]);

  if (!errorMessage) {
    return <p className="center-text">Går med i spelet...</p>;
  }

  return (
    <div className="page">
      <p className="error">{errorMessage}</p>
      <p className="center-text">
        <Link to="/">Tillbaka till startsidan</Link>
      </p>
    </div>
  );
}

export default JoinPage;

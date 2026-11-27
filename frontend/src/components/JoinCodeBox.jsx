// Shows a game's join code big, with buttons to copy the code or a link.
import { useState } from 'react';
import { copyText, joinLink } from '../gameCode';

function JoinCodeBox({ code }) {
  const [copiedMessage, setCopiedMessage] = useState('');

  async function handleCopy(text, message) {
    const worked = await copyText(text);
    if (worked) {
      setCopiedMessage(message);
    } else {
      // Clipboard blocked (old browser / not https) – show it so it can be copied by hand
      window.prompt('Kopiera:', text);
    }
  }

  return (
    <div className="section join-code-box">
      <span className="join-code-label">Kod för att gå med</span>
      <span className="join-code">{code}</span>
      <div className="admin-buttons join-code-buttons">
        <button className="button-secondary" onClick={() => handleCopy(code, 'Koden är kopierad!')}>
          Kopiera kod
        </button>
        <button className="button-secondary" onClick={() => handleCopy(joinLink(code), 'Länken är kopierad!')}>
          Kopiera länk
        </button>
      </div>
      {copiedMessage && <span className="join-code-copied">{copiedMessage}</span>}
    </div>
  );
}

export default JoinCodeBox;

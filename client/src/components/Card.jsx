import { SUIT, RED } from '../cards.js';

export function Card({ card, selected, onClick, small }) {
  const joker = card.rank === 'JOKER';
  const cls = ['card', RED.has(card.suit) ? 'red' : '', joker ? 'joker' : '', selected ? 'sel' : '', small ? 'small' : ''].join(' ');
  const body = joker ? (
    <>
      <span className="corner">J<br />★</span>
      <span className="pip">★</span>
      <span className="jk">JOKER</span>
    </>
  ) : (
    <>
      <span className="corner">{card.rank}<br />{SUIT[card.suit]}</span>
      <span className="pip">{SUIT[card.suit]}</span>
      <span className="corner br">{card.rank}<br />{SUIT[card.suit]}</span>
    </>
  );
  if (onClick)
    return (
      <button type="button" className={cls} onClick={onClick} aria-pressed={!!selected} aria-label={joker ? 'Joker' : `${card.rank} of ${card.suit}`}>
        {body}
      </button>
    );
  return <div className={cls}>{body}</div>;
}

export function CardBack({ style, small }) {
  return <div className={'card back' + (small ? ' small' : '')} style={style} />;
}

export function shortCard(c) {
  return c.rank === 'JOKER' ? 'Joker' : `${c.rank}${SUIT[c.suit]}`;
}

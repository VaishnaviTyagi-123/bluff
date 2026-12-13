export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
export const RED = new Set(['H', 'D']);
const ONE = { A: 'Ace', 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Nine', 10: 'Ten', J: 'Jack', Q: 'Queen', K: 'King' };
const MANY = { 6: 'Sixes' };
export const rankName = (r, n = 1) => (n === 1 ? ONE[r] : MANY[r] || ONE[r] + 's');
export const claimText = (n, r) => `${n} ${rankName(r, n)}`;

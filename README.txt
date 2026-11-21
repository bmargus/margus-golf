MARGUS GOLF - DEPLOYMENT

1. Create a new GitHub repository named margus-golf.
2. Upload package.json, server.js, and the public folder (containing index.html) to the ROOT of the repository.
3. On Render, create a NEW Web Service linked to that GitHub repository.
   Runtime: Node
   Build command: npm install
   Start command: npm start
   Instance count: 1 (one shared game table).
4. Open the Render URL on each player's device. Each player selects their own name.
5. The first connected player is the host and selects players and 6 or 9 rounds.

RULES
- Two standard 52-card decks, no jokers.
- 9 cards in a 3x3 grid. Cards at middle left and middle right start face up.
- On each turn, draw from the deck or take the top discard.
- Swap the drawn card for any card in your grid, OR (if drawn from deck)
  discard it and flip one of your face-down cards.
- Three cards of the same rank in any vertical column score zero for that column.
- A=1, 2-10=face value, J/Q=10, K=0. Lowest cumulative score wins.
- Once a player has all nine cards face up, each other player gets one final turn.
- At round end, all remaining face-down cards are revealed and scored.

NOTES
- There is only one shared game table and no room code.
- The game is held in server memory; a Render restart resets it.
- Players can rejoin after disconnecting by choosing their name.
- Host-only controls: Start, Next Round, Play Again, Quit & Exit.

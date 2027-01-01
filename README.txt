MARGUS GOLF - TWO- OR THREE-PLAYER FAMILY GAME

Deployment: Keep the existing Render Node Web Service linked to this repository.
Build command: npm install
Start command: npm start
Test command: npm test
Use one instance, since the shared game is stored in server memory.
Node 18+ is required. No external runtime dependencies.

Open the same website on two or three devices. Choose Brad, Jarrett or Quinn, or choose Guest and enter your name.
The first connected player is the host and chooses six or nine rounds.
As soon as at least two players join, the host can start a two- or three-player game.
The connected players at the moment Start is pressed are the participants for
the entire game. A third player can join while a two-player game is running
and wait for the next game; he does not interrupt play. Return to the lobby
to start with the newly connected players. If the host disconnects, another
connected participant becomes host. No room codes.
To reconnect, refresh the page or select your own name on a new device once
the previous connection has closed. Only one connection per name is allowed.

RULES
- Fresh shuffled standard 52-card deck each round; no jokers.
- Nine face-down cards per player. Each selects three, can deselect any
  before confirmation, and presses Flip to reveal them together. Play begins
  only once all participating players confirm.
- At the start of a turn, click any of your nine cards to replace it with
  the top discard in one step. The replaced card lands face up on the discard pile.
- Or click the center deck to reveal a new card privately. Then click any
  of your nine cards to replace it, or click the discard pile to discard
  the drawn card without flipping or replacing any card. The draw-pile count
  is on the deck itself; the separate drawn slot is face up only for its owner.
- Card transfers animate for all participating players, with optional sound effects.
  Round-start and final-turn announcements are visible to everyone.
- A=1, 2=-2, 3-10=face value, J/Q=10, K=0.
- Three same-rank cards in any complete row, column or diagonal score zero.
- Four adjacent same-rank cards forming a 2x2 square score -20 total.
  The four distant corners of the grid do not count as a square.
- First player to reveal all nine gives each other player one final turn.
- If the deck runs out, finish resolving the last drawn card, then stop.
- Reveal and score all remaining cards at round end; lowest total wins.
- The starting seat rotates each round.
- Live score covers only visible cards. Total covers completed rounds.
- Results include the scorecard, cumulative lines, and comparative statistics.
  Tied rounds count for each tied winner. Combination statistics are recorded
  at round end. No all-time records or individual awards.

A server restart resets the current game. Host can end the game or advance rounds.

CARD ART
Ordinary face artwork: PNG & SVG Playing Cards, rnvannatta/playing-cards
https://github.com/rnvannatta/playing-cards (CC0 / public domain as stated
in the upstream README and COPYING file). Converted to WebP for the web.
The four Jack cards feature original custom family portraits: Quinn (spades),
Jarrett (hearts), Colton (clubs) and Cade (diamonds), based on supplied photos.
The original photos are not served by the game. All four customized jacks
retain their ordinary ten-point value.

OPENING THEME
The supplied Margus Golf song plays from the lobby through the first-round opening flips,
then fades out when the first turn starts. Browsers that block autoplay
start playback when a player selects a name or presses Play theme. Pause
the theme independently on each device. The original song is served as MP3.
The lobby features an original photorealistic coastal golf-course backdrop and
a framed version of the original colorful family golf-cart illustration.


# Quiz Night

A pub quiz on one BUSY Bar. Two players (or two teams) sit in front of the bar, each with a buzzer: **Start** for player 1, **OK** for player 2. The question and the options run across the front display. Whoever buzzes first picks an answer with the wheel. The host sits behind the bar: the back display shows the right answer, the scores and what is going on. There is a solo mode too, and a built-in question pack for when there is no network.

Questions come from [Open Trivia DB](https://opentdb.com), a free trivia database with thousands of questions.

<img src="screenshots/front-1@8x.png" width="576" alt="Front: the question scrolls on the first line, the options on the second, a green time bar on the left">
<img src="screenshots/front-2@8x.png" width="576" alt="Front: player 1 buzzed in and picks an option with the wheel">
<img src="screenshots/front-3@8x.png" width="576" alt="Front: player 1 was right, plus 3 points, the right answer in green">
<img src="screenshots/front-4@8x.png" width="576" alt="Front: the final screen with confetti">
<img src="screenshots/back-1@8x.png" width="480" alt="Back: the host's view with the right answer, the scores and the question">
<img src="screenshots/back-2@8x.png" width="480" alt="Back: the host sees which option player 1 is about to lock in">
<img src="screenshots/back-4@8x.png" width="480" alt="Back: the title screen in Solo mode, with the Open Trivia DB credit">
<img src="screenshots/back-5@8x.png" width="480" alt="Back: a solo question with four options and the pick marked">
<img src="screenshots/back-6@8x.png" width="480" alt="Back: the final scores">

## How to use

**On the title screen**

- **Wheel turn**: switches between **Duel** and **Solo**
- **OK** or **Start**: starts a game
- **Back**: quits the app

**Duel** (two players in front, the host behind the bar)

- **Start**: player 1's buzzer
- **OK**: player 2's buzzer
- **Wheel turn**: the player who buzzed in picks an option
- **The same buzzer again**: locks the answer in
- **Back**: pauses the game (the host's menu)

The buzzers react on the press, so the faster finger wins. A wrong answer, or no answer in 10 seconds, hands the question to the other player, with the wrong option struck out: a steal. If nobody buzzes before the time runs out, the answer is shown and the game moves on. A right answer scores 1 point for an easy question, 2 for a medium one and 3 for a hard one. After the last question the front shows the winner, with confetti.

**Solo** (you play from behind the bar)

- **Wheel turn**: picks an option
- **OK** or **Start**: locks it in
- **Back**: pauses the game

The question and all four options are on the back display; the front shows your score to the room. The app keeps your best score.

**The pause menu** (Back during a game): turn the wheel to choose **Resume**, **Skip question** or **End game**, and press OK. Back again resumes.

During the answer screen, OK or Start goes to the next question at once; otherwise it comes by itself after a few seconds.

## Settings

In the BUSY Bar's web page (http://10.0.4.20 over USB, or the bar's address on Wi-Fi): Apps, Quiz Night.

- **Mode**: the mode the title screen starts in; the wheel changes it there.
- **Category**: Any, or one of ten Open Trivia DB categories.
- **Difficulty**: Any, Easy, Medium or Hard.
- **Questions per game**: 5 to 30.
- **Seconds per question**: how long the buzzers stay open in a duel, or how long you have in solo.
- **Download questions from Open Trivia DB**: off plays the built-in pack only.
- **Sounds**: buzz, right, wrong and the final fanfare.

The title screen picks up changed settings within five seconds; a game in progress keeps the settings it started with.

## Offline

Without a network, or when Open Trivia DB does not answer, the game uses its own pack of 50 general-knowledge questions, written for this app. Category and difficulty do not filter the pack. The back of the title screen says where the questions come from. When the network comes back, downloaded questions take over by themselves.

## Network use

The app talks to one server, `opentdb.com`, over HTTPS, and sends nothing about you or your bar. It asks for 10 questions at a time, keeps at most a few batches, and waits at least 5.5 seconds between requests, as Open Trivia DB asks. A session token from Open Trivia DB keeps the same question from coming twice in one session. On a failure it backs off, up to two minutes between tries.

## Credits and license

Trivia questions are from [Open Trivia DB](https://opentdb.com), licensed under [Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)](https://creativecommons.org/licenses/by-sa/4.0/). The app shows them as they come, with HTML entities decoded and non-ASCII letters spelled in ASCII, because the bar's fonts are ASCII only. The back of the title screen credits Open Trivia DB too.

The app's code and its built-in question pack are under the MIT license (see `LICENSE`). Sounds are the BUSY Bar's own.

## How it is made

- `src/game.ts`: the game as pure functions of the state and the time: phases, buzzers, steals, the pause, scores.
- `src/questions.ts`: reading Open Trivia DB's answer, shuffling options, the built-in pack.
- `src/decode.ts`: percent-decoding (`encode=url3986`) that never throws, and an ASCII spelling of accented letters and typographic punctuation. The bar's runtime has no `TextDecoder`.
- `src/ui.ts`: both displays as a function of the state. Every frame has the same element ids, so a change is one draw request and nothing blinks. Long lines scroll on the bar itself.
- `src/bar.ts`: sends only the elements that changed, one request at a time.
- `tests/quiz.test.ts`: decoding, parsing, the pack, every path of the game, the word wrap.

## Build, test and install

```sh
npm ci
npm test              # Node 24 or newer
npm run build         # dist/io.github.jacks0n23.quiznight.tgz
npm run app:install   # on a BUSY Bar connected over USB
```

Or open the folder in BUSY Bar Emulator and press Refresh.

Made for [BUSY Bar](https://busy.app).

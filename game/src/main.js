// Boot and the one loop: one keypress is one turn, and the renderer paints
// what is there after every turn.
//
// ?seed=N fixes the mountain. ?shot=cover|encounter|return|end (with &seed=N)
// stages that scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot.
import { createGame, startGame, tryMove, waitTurn, useHerb, encounterAction } from './world.js';
import { createRenderer } from './render.js';
import { createInput } from './input.js';
import { stageShot } from './shots.js';

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const renderer = createRenderer(canvas);
let helpOpen = false;

function announce(message) {
  status.textContent = message;
}

function runShot(name) {
  const game = stageShot(name, seed);
  let painted = 0;
  function paint() {
    renderer.draw(game, false);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput();
  let game = createGame(seed);
  announce(`When the Mountain Calls. Seed ${seed}. Press Enter to begin.`);

  function restart(newSeed) {
    game = createGame(newSeed);
    helpOpen = false;
    renderer.draw(game, false);
    announce(`New mountain. Seed ${newSeed}. Press Enter to begin.`);
  }

  function handleKey(key) {
    if (key === '?') {
      if (game.phase !== 'title' && game.phase !== 'over') {
        helpOpen = !helpOpen;
        renderer.draw(game, helpOpen);
      }
      return;
    }
    if (key === 'Escape') {
      helpOpen = false;
      renderer.draw(game, false);
      return;
    }
    if (key === 'Enter') {
      if (game.phase === 'title') {
        startGame(game);
        announce('Playing. Find the waystone in Region 3.');
      } else if (game.phase === 'over') {
        restart(game.seed);
      }
      return;
    }
    if (key === 'r') {
      restart(Math.floor(Math.random() * 4294967296));
      return;
    }
    if (key === 'n') {
      restart(game.seed);
      return;
    }
    if (helpOpen) return;
    if (game.phase === 'play') {
      const move = input.moveOf(key);
      if (move) { tryMove(game, move[0], move[1]); return; }
      if (key === '.') { waitTurn(game); return; }
      if (key === 'e') { useHerb(game); return; }
      return;
    }
    if (game.phase === 'encounter') {
      if (key === 'a' || key === 's' || key === 't' || key === 'g' || key === 'f') {
        encounterAction(game, key);
        return;
      }
      if (key === 'e') { useHerb(game); return; }
    }
  }

  function frame() {
    requestAnimationFrame(frame);
    for (const key of input.take()) handleKey(key);
    renderer.draw(game, helpOpen);
  }
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();

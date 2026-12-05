'use strict';

/**
 * Autonomous behaviour engine.
 *
 * Every few seconds (average = settings.randomActionFreq, jittered) the engine
 * picks one suitable action from a weighted pool.  Each action has its own
 * cooldown, and the pet can always interrupt autonomous actions with user
 * input (the pet calls `cancel()` which resets the timer).
 */
class Behavior {
  constructor(pet) {
    this.pet = pet;
    this.next = 0;
    this.cooldowns = {};
    this.lastAction = null;
    this.history = [];
  }

  /** Average delay between two decisions, jittered to avoid metronomes. */
  delay() {
    const base = Math.max(5, this.pet.settings.randomActionFreq || 20) * 1000;
    return base * (0.55 + Math.random() * 0.9);
  }

  reset(delayFactor = 0.6) {
    this.next = performance.now() + this.delay() * delayFactor;
  }

  cancel() {
    this.reset(0.8);
  }

  cool(name, ms) {
    this.cooldowns[name] = performance.now() + ms;
  }

  ready(name) {
    return (this.cooldowns[name] || 0) <= performance.now();
  }

  /** Weighted random pick among the options that pass their cooldown. */
  choose(ctx) {
    const pool = [];
    const add = (name, weight, cooldown, extra) => {
      if (!this.ready(name)) return;
      pool.push({ name, weight: weight * (extra || 1), cooldown });
    };

    if (ctx.nearEdge && ctx.edgeInteract) {
      add('peek', 3, 15000);
      add('sitedge', 2.2, 30000);
      add('wave', 2, 12000);
      add('lookaround', 1.4, 8000);
      add('walk', 1.2, 6000);
    } else {
      add('lookaround', 4, 9000);
      add('walk', ctx.wander ? 5 : 0, 5000);
      add('happy', 2, 18000);
      add('sit', 2, 25000);
      add('wave', 1.4, 15000);
      add('yawn', 1.2, 30000);
      add('stretch', 1, 30000);
      add('dance', 0.7, 45000);
      add('sleep', 0.9, 60000);
      add('walkToEdge', ctx.edgeInteract ? 1.6 : 0, 22000);
    }

    const total = pool.reduce((sum, p) => sum + p.weight, 0);
    if (total <= 0) return null;
    let roll = Math.random() * total;
    for (const item of pool) {
      roll -= item.weight;
      if (roll <= 0) return item;
    }
    return pool[pool.length - 1];
  }

  update(ctx) {
    const now = performance.now();
    if (!ctx.canAct) { this.next = now + this.delay(); return; }
    if (now < this.next) return;

    const choice = this.choose(ctx);
    this.next = now + this.delay();
    if (!choice) return;

    this.cool(choice.name, choice.cooldown);
    this.lastAction = choice.name;
    this.history.push({ name: choice.name, at: Date.now() });
    if (this.history.length > 40) this.history.shift();
    this.pet.auto(choice.name);
  }
}

window.Behavior = Behavior;

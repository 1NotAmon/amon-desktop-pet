'use strict';

/**
 * Clip registry: the single source of truth for animation priorities.
 *
 * priority (higher wins):
 *   0     idle
 *   6     blink overlay
 *   8-14  resting states (sit / sleep / sitedge)
 *   16-22 locomotion + small autonomous actions (walk, run, crouch, peek)
 *   24-30 expressive autonomous actions (yawn, stretch, wave, dance)
 *   40    click reaction
 *   75-95 system states (recover, fall, drag) - always interrupt
 *
 * `loop:false` clips return to the clip they interrupted (`returnTo`).
 * `hold` is how long a looping clip stays before returning (ms, 0 = forever).
 * `fade` marks clips that may be replaced mid-flight without a "snap".
 */
const CLIP_REGISTRY = {
  idle:       { priority: 0,  loop: true,  label: '待機' },
  blink:      { priority: 6,  loop: false, label: '眨眼' },
  sleep:      { priority: 8,  loop: true,  label: '打瞌睡' },
  sleepdeep:  { priority: 8,  loop: true,  label: '熟睡' },
  sit:        { priority: 10, loop: true,  label: '坐下' },
  sitedge:    { priority: 12, loop: true,  label: '坐在邊緣' },
  lookaround: { priority: 14, loop: true,  label: '四處張望' },
  walk:       { priority: 16, loop: true,  label: '走動' },
  run:        { priority: 18, loop: true,  label: '奔跑' },
  crouch:     { priority: 20, loop: false, label: '蹲下' },
  peek:       { priority: 22, loop: true,  label: '探頭' },
  yawn:       { priority: 24, loop: false, label: '打哈欠' },
  stretch:    { priority: 25, loop: false, label: '伸懶腰' },
  wave:       { priority: 30, loop: false, label: '揮手' },
  dance:      { priority: 30, loop: true,  label: '跳舞' },
  happy:      { priority: 40, loop: false, label: '跳躍' },
  recover:    { priority: 75, loop: false, label: '爬起來' },
  fall:       { priority: 80, loop: true,  label: '掉落' },
  drag:       { priority: 95, loop: true,  label: '被拖曳' }
};

const SIDE_VIEW_CLIPS = new Set(['walk', 'run']);

window.CLIP_REGISTRY = CLIP_REGISTRY;
window.SIDE_VIEW_CLIPS = SIDE_VIEW_CLIPS;

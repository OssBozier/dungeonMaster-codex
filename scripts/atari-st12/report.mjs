// Package the two local runs as one offline viewer. No disk, state or executable is embedded.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const folder = resolve(process.argv[2]);
const read = name => readFileSync(resolve(folder, name));
const st = JSON.parse(read('trace.json'));
const web = JSON.parse(read('browser/trace.json'));
const directions = ['NORTH', 'EAST', 'SOUTH', 'WEST'];
const route = st.hall.positions.map(s => [s.x, s.y, directions[s.direction]]);
assert.deepEqual(web.route.map(s => [s.x, s.y, s.dir]), route);
assert.equal(web.errors.length, 0);
const at = name => web.log.find(row => row.name === name);
const wake = runs => runs.find(row => !row.state.asleep && row.frame > runs.find(r => r.state.asleep).frame);
assert.ok(wake(st.miss) && wake(st.hit) && !wake(st.closed));
const browserHP = at('open-result').hp;
const originalCase = browserHP === 48 ? 'miss' : 'hit';
const originalHP = st[originalCase].at(-1).state.hp;
const screens = [
    ['entrance', 'Hall of Champions', 'Both parties start at (1, 3) facing south. Coordinates are local to each map, starting with map 0.'],
    ['iaido', 'Iaido’s mirror', 'All ' + (route.length - 1) + ' steps and turns matched. The party ends at (10, 4) facing north. The browser uses its existing 3D view.'],
    ['mirror', 'Recruitment', 'Both games offer resurrection or reincarnation. This run chose resurrection.'],
    ['resurrected', 'Resurrection', 'Iaido joins immediately. His mirror empties and closes. He begins with 48 health, 65 stamina and 11 mana.'],
    ['inventory', 'Champion sheet', 'The sword and clothing are equipped. The sleep button is available with all three bars full.'],
    ['sleep', 'Sleeping at full health', 'The game clock keeps advancing. Movement keys leave the party asleep. Enter or a click in the dungeon view wakes it.'],
    ['frozen', 'Freezing the game', 'Escape stops time. A second Escape resumes sleep. The Atari clock stayed on tick ' + st.rest.freeze.tick + ' for 100 frames.'],
    ['stairs', 'First stair landing', 'The party lands on (3, 1) facing north. Turning either way or backing up returns to (3, 15) in the Hall.'],
    ['approach', 'First mummy gate', 'Iaido approaches (6, 0) on map 1, facing south. The gate is one square ahead.'],
    ['closed-result', 'Gate closed', 'Both runs kept Iaido asleep at 48 HP for at least 99 game ticks.'],
    [originalCase + '-result', 'Gate open', 'A melee attempt woke Iaido. The Atari ' + originalCase + ' left him at ' + originalHP + ' HP. The browser ended at ' + browserHP + ' HP. The runs used independent random rolls. The two Atari trials ended at 48 HP on a miss and 33 on a hit.', 'open-result'],
];
const image = (file, alt) => '<img width="640" height="400" alt="' + alt + '" src="data:image/png;base64,' + read(file + '.png').toString('base64') + '">';
const rows = screens.map(([file, title, note, browser = file], i) => {
    const point = at(browser);
    const label = 'Map ' + point.level + ' &nbsp; / &nbsp; (' + point.x + ', ' + point.y + ') &nbsp; ' + point.dir.toLowerCase();
    return '<article id="s' + i + '"' + (i ? ' hidden' : '') + '><div class="line"><h2>' + title +
        '</h2><span>' + label + '</span></div><div class="pair"><figure><figcaption>Atari ST &nbsp;·&nbsp; Hatari</figcaption>' +
        image(file, 'Atari ST ' + title) + '</figure><figure><figcaption>Browser &nbsp;·&nbsp; Chrome</figcaption>' +
        image('browser/' + browser, 'Browser ' + title) + '</figure></div><p>' + note + '</p></article>';
});
const html = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Dungeon Master | Atari ST comparison</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#ecf1e7;background:#0c1715;font:16px/1.5 system-ui,sans-serif}
main{width:min(1420px,94vw);margin:3vh auto}h1,h2{font:normal clamp(24px,3.4vw,50px)/1.1 Georgia,serif;margin:8px 0}
h2{font-size:clamp(23px,2vw,34px)}header,.line,nav{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
header{padding:0 0 18px;border-bottom:1px solid #36544b;margin-bottom:16px}small,span,footer,figcaption{color:#a8c4b9}
small,figcaption{font-size:12px;text-transform:uppercase;letter-spacing:.13em;font-weight:600}figcaption{padding:10px 0}
button,select{border:1px solid #44675f;padding:9px 13px;font:inherit;border-radius:7px;background:#182c27;color:#eff8f1;cursor:pointer}
button:hover,button:focus-visible,select:focus-visible{background:#315a4c}button:disabled{opacity:.38;cursor:default}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:18px}figure{margin:0}img{width:100%;height:auto;display:block;border:1px solid #28483c}
figure:first-child img{image-rendering:pixelated}p{max-width:90ch;font-size:18px;color:#dae9de}footer{border-top:1px solid #36544b;padding:15px 0;font-size:14px}
@media(max-width:800px){.pair{grid-template-columns:1fr}select{max-width:55vw}nav{gap:6px}button{padding:8px}main{margin:16px auto}}
</style><main><header><div><small>Dungeon Master &nbsp; / &nbsp; English 1.2</small><h1>Atari ST comparison</h1></div>
<nav><button id="prev" aria-label="Previous scene">←</button><select id="scene" aria-label="Scene">
${screens.map(([,title], i)=>'<option>'+(i+1)+' · '+title+'</option>').join('')}</select>
<button id="next" aria-label="Next scene">→</button></nav></header>
<section aria-live="polite">${rows.join('')}</section>
<footer>Recorded locally from the supplied STX and the Windows checkout. The screenshots show matching actions at different times. The browser retains its 3D graphics and interface. The potion ceiling of 250 is tested separately.</footer>
</main><script>
const picker=document.querySelector('#scene'), back=document.querySelector('#prev'), forward=document.querySelector('#next');
const articles=[...document.querySelectorAll('article')];
function show(i){
  const n=Math.max(0,Math.min(i,articles.length-1));
  articles.forEach((article,j)=>article.hidden=j!==n);
  picker.selectedIndex=n;back.disabled=n===0;forward.disabled=n===articles.length-1;
}
picker.onchange=()=>show(picker.selectedIndex);back.onclick=()=>show(picker.selectedIndex-1);forward.onclick=()=>show(picker.selectedIndex+1);
document.addEventListener('keydown',e=>{if(e.target===picker)return;if(e.key==='ArrowLeft')back.click();if(e.key==='ArrowRight')forward.click()});
show(0);
</script></html>`;
writeFileSync(resolve(folder, 'Atari-ST-comparison.html'), html);
console.log('Created ' + screens.length + ' comparison scenes.');

import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowLeftRight, BookOpen, ChevronRight, Shield } from 'lucide-react';
import { getChampions, type Champion } from '../data/champions';
import { preloadDungeonBootstrapData } from '../data/dungeonData';
import { buildChampionInitialXP, skillExperienceToLevel } from '../data/skillProgression';
import { buildOriginalLevelUpChampionUpdate } from '../engine/systems/originalChampionLeveling';
import { createReincarnatedChampion } from '../engine/systems/resurrection';
import './guide.css';

// Keep the guide independent of the game's public directory, even on file://.
const portraits = import.meta.glob<string>('./portraits/*.webp', {
    eager: true, query: '?inline', import: 'default',
});

function guideChampion(champion: Champion): Champion {
    const image = champion.portrait.split('/').pop()!.replace(/\.png$/, '.webp');
    const portrait = portraits['./portraits/' + image];
    if (!portrait) throw new Error('Missing guide portrait for ' + champion.name);
    return { ...champion, portrait };
}

const party = [
    ['HISSSSA', 'Front left', '58 strength', 'Highest strength in the hall, 80 health and 5 mana. Give him a weapon early and train him in magic too.'],
    ['STAMM', 'Front right', '80 stamina', 'An axe, 75 health and 55 fire resistance. Loan him the Moonstone and rest to get his first mana.'],
    ['CHANI', 'Rear left', '57 wisdom', 'Train Wizard and Priest. Her Moonstone adds 3 maximum mana while worn. Share it when another champion needs a start.'],
    ['WUUF', 'Rear right', '30 mana', 'An empty flask makes early healing possible. Use low-power potions to train Priest and throw spare weapons from the back.'],
];
const fields = {
    strength: 'Strength', health: 'Health', stamina: 'Stamina', dexterity: 'Dexterity',
    wisdom: 'Wisdom', mana: 'Mana', vitality: 'Vitality', antiMagic: 'Anti-magic', antiFire: 'Anti-fire', luck: 'Luck',
};
type Stat = keyof typeof fields;
const stats = Object.keys(fields) as Stat[];
const rank = ['Untrained', 'Neophyte', 'Novice', 'Apprentice', 'Journeyman'];
const label = (c: Champion) => c.name.toLowerCase().replace(/(^| )\w/g, s => s.toUpperCase());
const value = (c: Champion, stat: Stat) => stat === 'stamina' ? c.stamina / 10 : c[stat];
const displayedRank = (xp: number) => skillExperienceToLevel(xp) - 1;
function ranks(c: Champion) {
    const xp = buildChampionInitialXP(c.skills);
    return (['fighter', 'ninja', 'priest', 'wizard'] as const)
        .filter(k => displayedRank(xp[k]) > 0)
        .map(k => rank[displayedRank(xp[k])] + ' ' + k).join(' · ');
}

// Each trained rank must be crossed in a separate award. None of the
// twelve random mirror bonuses affect health, stamina or mana.
function fighterHealth(c: Champion, from: number, to: number) {
    function train(randomInt: (size: number) => number) {
        let result = c;
        for (let i = from + 1; i <= to; i++) {
            result = buildOriginalLevelUpChampionUpdate(result, 'fighter', i + 1, randomInt);
        }
        return result.health;
    }
    const min = train(() => 0), max = train(n => n - 1);
    return min === max ? String(min) : min + '–' + max;
}

const topics = ['Reincarnate or resurrect?', 'Best four', 'Best duo', 'Zero mana', 'How to train', 'Strongest heroes', 'Safe sleep', 'Potion cap 250'];
function mentionedChampions(q: string, roster: Champion[]) {
    const query = q.replace(/\bhis+a\b/g, 'hissssa').replace(/\bwutse\b/g, 'wu tse');
    return roster.filter(c => query.includes(c.name.toLowerCase()))
        .sort((a,b) => query.indexOf(a.name.toLowerCase()) - query.indexOf(b.name.toLowerCase()));
}

function requestedStat(q: string) {
    const key = stats.find(k => q.includes(fields[k].toLowerCase()) || q.includes(k.toLowerCase()));
    if (key) return key;
    if (/\bhp\b|toughest/.test(q)) return 'health';
    if (/fastest|most agile/.test(q)) return 'dexterity';
    if (/strongest|stronger/.test(q)) return 'strength';
}

function answer(input: string, roster: Champion[]) {
    const q = input.toLowerCase().trim();
    const names = mentionedChampions(q, roster);
    const stat = requestedStat(q);
    if (/\b250\b|stat potions?|potions?.*(cap|limit|boost|stack|strength|dexterity|wisdom|vitality)|(strength|dexterity|wisdom|vitality|stack|boost).*potion/.test(q)) {
        return 'Our local exception raises the stat potion cap from 170 to 250. You can stack temporary boosts to strength, dexterity, wisdom and vitality. Gains taper above 120 and again above 150. Boosts fade over time, so drink them just before a fight. Luck keeps its original limit of 170.';
    }
    if (/reincarn|resurrect|mirror|growth/.test(q)) {
        const stamm = roster.find(c => c.name === 'STAMM')!;
        const health = fighterHealth(createReincarnatedChampion(stamm, () => 0), 0, 4);
        return `I’d reincarnate for a long campaign. Both paths let you train all four professions. Reincarnation lets you earn the early level bonuses again. Stamm can reach ${health} health when he regains Journeyman Fighter. Resurrect him to start at that rank with ${stamm.health} health.`;
    }
    if (/two (or|vs) four|2 (or|vs) 4|how many (heroes|champions)/.test(q)) return 'Four gives you more carrying capacity, backup healers and room for mistakes. A pair consumes less food and water, and each member gets more practice. I’d start with four for a first run.';
    if (/best four|party|team|lineup|which heroes|best heroes|best champions/.test(q)) return 'Hissssa and Stamm in front, Chani and Wuuf behind. Stamm brings an axe and staying power. For a second fighter who starts with mana, swap Stamm for Sonja. She has 54 strength and 2 mana.';
    if (/duo|pair|two heroes|two champions/.test(q) && names.length < 2) return 'Take Hissssa and Chani for strength and wisdom. Pick Wuuf instead of Chani for 30 starting mana and an empty flask. With two heroes, both need combat and healing practice.';
    if (/zero mana|no mana|moonstone|(stamm|halk).*(learn|cast).*magic/.test(q)) return 'Lend Chani’s Moonstone to Stamm or Halk. Wear it around the neck for +3 maximum mana, then rest to refill. Try a low-power stamina potion with an empty flask. Return the stone once the wearer develops natural mana.';
    if (/sleep|resting|wake/.test(q)) return 'Clear the room and close a solid door. Monsters move and missiles keep flying as you sleep. A melee attack can wake you even if it misses. A damaging missile wakes you on impact. Poison clouds can hurt you without waking you.';
    if (/train|level|spell|\bheal(?:ing)?\b|potion|skill|experience|\bxp\b/.test(q)) return 'Rotate front-line duties for Fighter growth, throw for Ninja, make potions for Priest and cast light for Wizard. Start with the lowest power. Lo Ya makes a stamina potion and Lo Vi a healing potion. Use an empty flask. Sleep behind a closed door.';
    if (/front row|best fighter|best warrior|strongest fighter/.test(q) && !names.length) return 'Hissssa has the most strength at 58, with 80 health and 5 mana. Pair him with Stamm for an axe and stamina, Halk for raw power and health, or Sonja for strength with a little mana.';
    if (/wizard|mage|caster|priest/.test(q) && !names.length) return 'Chani has the best starting wisdom at 57. For instant spellcasting, Tiggy has 35 mana but only 25 health. Wuuf has 30 mana and a flask for potions. Keep them in the back row.';
    if (names.length >= 2) {
        const [a,b] = names;
        const leads = (x: Champion, y: Champion) => stats.filter(k => value(x,k) > value(y,k)).map(k => fields[k].toLowerCase()).join(', ') || 'no starting attributes';
        return label(a) + ' leads on ' + leads(a,b) + '. ' + label(b) + ' leads on ' + leads(b,a) + '. See the full comparison below.';
    }
    if (names.length === 1) {
        const a = names[0];
        const best = (stat ? [stat] : stats).map(k => ({key:k, place: 1 + roster.filter(x => x[k] > a[k]).length})).sort((a,b) => a.place - b.place)[0];
        return label(a) + ' ranks #' + best.place + ' for ' + fields[best.key].toLowerCase() + ' (' + value(a,best.key) + '). Starting skills if resurrected include ' + ranks(a) + '.';
    }
    if (stat) {
        const k = stat;
        return 'Top five for ' + fields[k].toLowerCase() + ' before equipment or random bonuses. ' +
            [...roster].sort((a,b) => b[k]-a[k]).slice(0,5).map(c => label(c) + ' ' + value(c,k)).join(' · ') + '.';
    }
    return 'Try a champion name, two names such as “Chani vs Boris”, or a stat such as “most mana”. For an open-ended strategy discussion, ask in the Dungeon Master chat.';
}

export function Guide({ roster }: { roster: Champion[] }) {
    const find = (name: string) => roster.find(c => c.name === name)!;
    const [left, setLeft] = useState('STAMM');
    const [right, setRight] = useState('SONJA');
    const [query, setQuery] = useState('');
    const [asked, setAsked] = useState(topics[0]);
    const [sort, setSort] = useState<Stat>('strength');
    const [showAll, setShowAll] = useState(false);
    const a = find(left), b = find(right);
    const xp = buildChampionInitialXP(a.skills).fighter;
    const startRank = displayedRank(xp);
    const recruited = createReincarnatedChampion(a, () => 0);
    const ordered = [...roster].sort((x,y) => y[sort]-x[sort] || x.name.localeCompare(y.name));
    function ask(question: string) {
        const q = question.trim().toLowerCase();
        if (!q) return;
        const matches = mentionedChampions(q, roster);
        if (matches[0]) {
            setLeft(matches[0].name);
            setRight(matches[1]?.name ?? (matches[0].name === right ? left : right));
        }
        const k = requestedStat(q);
        if (k) setSort(k);
        setAsked(question);
        setQuery('');
    }
    function picker(c: Champion, first: boolean) {
        return <label className="picker"><img src={c.portrait} alt=""/><select aria-label={first ? 'First champion' : 'Second champion'} value={c.name}
            onChange={e => {
                if (e.target.value === (first ? right : left)) { setLeft(right); setRight(left); }
                else (first ? setLeft : setRight)(e.target.value);
            }}>
            {[...roster].sort((x,y) => x.name.localeCompare(y.name)).map(x => <option key={x.id} value={x.name}>{label(x)}</option>)}
        </select></label>;
    }

    return <>
        <header><span className="stamp"><Shield size={17}/> Dungeon Master · Field guide</span>
            <span className="edition">Atari ST 1.2 · English</span>
        </header>
        <h1>Hall of Champions</h1>
        <p className="intro">For a long campaign, <strong>I’d reincarnate these four.</strong> Each can earn the early rank bonuses again.</p>
        <div className="team">{party.map(([name,position,specialty,note]) => {
            const c = find(name);
            return <button key={name} className="card" onClick={() => {
                setLeft(name); setRight(({HISSSSA:'HALK',STAMM:'SONJA',CHANI:'BORIS',WUUF:'TIGGY'} as Record<string,string>)[name]);
                document.getElementById('compare')?.scrollIntoView({block:'center'});
            }}><div className="picture"><img src={c.portrait} alt=""/><span>{position}</span><h2>{label(c)}</h2></div>
                <div className="cardText"><strong>{specialty}</strong><ChevronRight size={16}/><p>{note}</p></div></button>;
        })}</div>
        <section className="ask"><span className="stamp"><BookOpen size={16}/> Strategy lookup</span>
            <form onSubmit={e => { e.preventDefault(); ask(query); }}>
                <input aria-label="Strategy question" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Try “Halk vs Stamm” or “Who has the most mana?”" maxLength={160}/>
                <button className="primary">Look up</button>
            </form>
            <div className="topics">{topics.map(t=><button key={t} onClick={()=>ask(t)} aria-pressed={asked===t}>{t}</button>)}</div>
            <div className="reply" aria-live="polite"><b>{asked}</b><p>{answer(asked,roster)}</p></div>
        </section>
        <div className="columns">
            <section id="compare"><h2>Compare champions</h2>
                <div className="pair">{picker(a,true)}<button aria-label="Swap champions" className="swap" onClick={()=>{setLeft(right);setRight(left);}}><ArrowLeftRight size={18}/></button>{picker(b,false)}</div>
                {stats.map(k=><div className="stat" key={k}>
                    <b className={a[k]>b[k]?'wins':''}>{value(a,k)}</b>
                    <span className="meter"><i style={{width:(100*a[k]/Math.max(...roster.map(x=>x[k])))+'%'}}/></span>
                    <span>{fields[k]}</span>
                    <span className="meter"><i style={{width:(100*b[k]/Math.max(...roster.map(x=>x[k])))+'%'}}/></span>
                    <b className={b[k]>a[k]?'wins':''}>{value(b,k)}</b>
                </div>)}
                <div className="pairRanks"><div>{ranks(a)}</div><div>{ranks(b)}</div></div>
                <small>Base values before equipment. Skills apply on resurrection.</small>
            </section>
            <section><h2>At the mirror</h2>
                <p>Follow {label(a)} to Journeyman Fighter. The table compares starting values and the health gained from earning Fighter ranks.</p>
                <table><thead><tr><th>{label(a)}</th><th>Resurrect</th><th>Reincarnate</th></tr></thead>
                <tbody><tr><th>Starting health</th><td>{a.health}</td><td>{recruited.health}</td></tr>
                    <tr><th>Starting stamina</th><td>{a.stamina/10}</td><td>{recruited.stamina/10}</td></tr>
                    <tr><th>Starting mana</th><td>{a.mana}</td><td>{recruited.mana}</td></tr>
                    <tr><th>Fighter XP needed</th><td>{Math.max(0,4000-xp).toLocaleString('en-US')}</td><td>4,000</td></tr>
                    <tr className="result"><th>Health at rank</th><td>{fighterHealth(a,startRank,4)}</td><td>{fighterHealth(recruited,0,4)}</td></tr>
                </tbody></table>
                <small>Fighter training only. Each rank is earned separately. Ranges compare possible rolls at equal rank. Training time differs.</small>
                <p className="rule">Both choices preserve health, stamina and mana. Resurrection keeps existing skills. Reincarnation resets all skills and distributes 12 extra points randomly among seven attributes, including luck.</p>
            </section>
        </div>
        <section><div className="row"><h2>Rank all 24</h2><select aria-label="Rank champions by" value={sort} onChange={e=>setSort(e.target.value as Stat)}>
            {stats.map(k=><option value={k} key={k}>{fields[k]}</option>)}</select></div>
            <div className="ranking">{ordered.slice(0,showAll?24:6).map(c=><button key={c.id} onClick={()=>{
                ask(label(c)); document.getElementById('compare')?.scrollIntoView({block:'center'});
            }}><span>{ordered.findIndex(x=>x[sort]===c[sort])+1}.</span>
                <img src={c.portrait} alt=""/>{label(c)}<strong>{value(c,sort)}</strong></button>)}</div>
            <button className="more" onClick={()=>setShowAll(!showAll)}>{showAll?'Show top six':'Show all champions'}</button>
        </section>
        <footer>Local guide · Uses the game’s champion data. No save changes. Lookup supports common strategy questions and comparisons.
            <div><a href="https://github.com/gondur/ReDMCSB_Release2/blob/master/SOURCE/ENGINE/CHAMPION.C#L517-L536">Atari mirror rules</a>
            <a href="https://github.com/gondur/ReDMCSB_Release2/blob/master/SOURCE/ENGINE/CHAMPION.C#L1947-L1992">Level bonuses</a>
            <a href="https://mocagh.org/ftl/dm-handbook.pdf">Dungeon Master handbook</a></div>
        </footer>
    </>;
}

const root = createRoot(document.getElementById('root')!);
preloadDungeonBootstrapData()
    .then(() => root.render(<Guide roster={getChampions().map(guideChampion)}/>))
    .catch(() => root.render(<p>Couldn’t load the champions. Check the local server and reload this page.</p>));

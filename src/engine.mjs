export const rounds = Object.freeze([30,30,30,45].map((seconds,i)=>({round:i+1,seconds,points:i+1,warmup:1,questions:10})));
export function score(round,warmup,correct){if(!Number.isInteger(round)||round<1||round>4)throw new RangeError('round');return warmup||!correct?0:round;}
export function canAnswer(phase,alreadyAnswered){return ['ACTIVE','OVERTIME'].includes(phase)&&!alreadyAnswered;}
export function rank(players){const sorted=[...players].sort((a,b)=>b.score-a.score);return sorted.map((p,i)=>({...p,place:i&&p.score===sorted[i-1].score?sorted.findIndex(x=>x.score===p.score)+1:i+1}));}
export function percentages(counts){const total=counts.reduce((a,b)=>a+b,0);return counts.map(n=>total?Math.round(n/total*100):0);}

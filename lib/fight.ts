// The final (owner, 2026-12-24): everybody puts the titles in order once, and every title meets every other one. In each
// meeting a person sides with the one they put higher. What wins most meetings comes first, so something everybody has
// high up beats something one person has at the top.
export interface Ballot { order: number[], no: number[] }   // no: "strong no", below everything else
export interface Placed { id: number, wins: number, duels: { id: number, for: number, against: number }[] }

// `field` comes in the order that breaks a tie.
export function fight(field: number[], ballots: Ballot[]): Placed[] {
  const at = (b: Ballot, id: number) => { const i = b.order.indexOf(id); return b.no.includes(id) ? 1000 : i < 0 ? 999 : i }   // not put in order: after those that are
  const out = field.map((id) => {
    const duels = field.filter(o => o !== id).map(o => ({ id: o, for: ballots.filter(b => at(b, id) < at(b, o)).length, against: ballots.filter(b => at(b, id) > at(b, o)).length }))
    return { id, wins: duels.filter(d => d.for > d.against).length, duels, points: duels.reduce((n, d) => n + Math.sign(d.for - d.against), 0), margin: duels.reduce((n, d) => n + d.for - d.against, 0) }
  })
  return out.sort((a, b) => b.points - a.points || b.margin - a.margin || field.indexOf(a.id) - field.indexOf(b.id)).map(({ id, wins, duels }) => ({ id, wins, duels }))
}

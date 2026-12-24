import { Bird, Bug, Cat, Dog, Fish, Ghost, Leaf, Rabbit, Rocket, Snail, Squirrel, Turtle, type LucideIcon } from 'lucide-react';
import { optionColor } from './colors';

/** Twelve avatar designs; a student is given one at random when they join. Order matters: index is stored. */
export const AVATARS: { icon: LucideIcon; name: string }[] = [
  { icon: Cat, name: 'Cat' },
  { icon: Dog, name: 'Dog' },
  { icon: Bird, name: 'Bird' },
  { icon: Fish, name: 'Fish' },
  { icon: Rabbit, name: 'Rabbit' },
  { icon: Turtle, name: 'Turtle' },
  { icon: Squirrel, name: 'Squirrel' },
  { icon: Bug, name: 'Bug' },
  { icon: Snail, name: 'Snail' },
  { icon: Rocket, name: 'Rocket' },
  { icon: Ghost, name: 'Ghost' },
  { icon: Leaf, name: 'Leaf' },
];

export function Avatar({ id, size = 28, className = '' }: { id: number; size?: number; className?: string }) {
  const a = AVATARS[((id % AVATARS.length) + AVATARS.length) % AVATARS.length];
  const Icon = a.icon;
  return (
    <span
      className={`inline-grid shrink-0 place-items-center rounded-full text-on-opt ${className}`}
      style={{ width: size, height: size, background: optionColor(id) }}
      role="img"
      aria-label={a.name}
    >
      <Icon style={{ width: size * 0.56, height: size * 0.56 }} strokeWidth={2.25} />
    </span>
  );
}

const ADJECTIVES = ['Brave', 'Clever', 'Curious', 'Gentle', 'Happy', 'Jolly', 'Kind', 'Lucky', 'Mighty', 'Nimble', 'Quick', 'Quiet', 'Sunny', 'Swift', 'Witty', 'Zesty'];
const ANIMALS = ['Otter', 'Panda', 'Koala', 'Falcon', 'Dolphin', 'Tiger', 'Lemur', 'Puffin', 'Yak', 'Wombat', 'Moose', 'Gecko', 'Heron', 'Bison', 'Lynx', 'Robin'];

/** A friendly two-word nickname, e.g. "Clever Otter". */
export function suggestNickname(): string {
  const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
  return `${pick(ADJECTIVES)} ${pick(ANIMALS)}`;
}

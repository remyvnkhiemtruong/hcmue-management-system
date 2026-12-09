import type { CSSProperties } from 'react';

const scenes = [
  { icon: '🦆', line: 'Biệt đội vịt đã tới!', emojis: ['🦆', '🐥', '💛'], motion: 'float' },
  { icon: '🛸', line: 'Đĩa bay bắt được tín hiệu!', emojis: ['🛸', '👽', '🪐'], motion: 'spiral' },
  { icon: '🥖', line: 'Bánh mì tiếp sức đã cập bến!', emojis: ['🥖', '🥐', '✨'], motion: 'burst' },
  { icon: '🐉', line: 'Rồng phun kim tuyến!', emojis: ['🐉', '🎊', '⭐'], motion: 'burst' },
  { icon: '🐸', line: 'Ếch nhảy lên bảng!', emojis: ['🐸', '🍃', '🎈'], motion: 'float' },
  { icon: '🚀', line: 'Tên lửa vừa cất cánh!', emojis: ['🚀', '🌙', '🛰️'], motion: 'spiral' },
] as const;

export type BoardScene = typeof scenes[number];

export function chooseBoardScene(previous?: BoardScene) {
  const options = scenes.filter((scene) => scene !== previous);
  return options[Math.floor(Math.random() * options.length)];
}

export function BoardCelebration({ scene }: { scene: BoardScene }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center overflow-visible motion-reduce:hidden">
      <style>{`
        @keyframes board-burst { from { opacity:1;transform:scale(.3) } to { opacity:0;transform:translate(var(--x),var(--y)) scale(1.2) } }
        @keyframes board-float { 0% { opacity:0;transform:translate(var(--x),80px) } 25%,65% { opacity:1 } 100% { opacity:0;transform:translate(var(--x),calc(var(--y) - 100px)) rotate(var(--r)) } }
        @keyframes board-spiral { 0% { opacity:0;transform:rotate(0deg) translateX(30px) rotate(0deg) } 30%,75% { opacity:1 } 100% { opacity:0;transform:rotate(var(--r)) translateX(var(--d)) rotate(calc(-1 * var(--r))) } }
      `}</style>
      {Array.from({ length: 20 }, (_, index) => {
        const angle = index * Math.PI * 2 / 20;
        const radius = 90 + (index % 4) * 30;
        return (
          <span key={index} className="absolute text-2xl sm:text-4xl" style={{
            '--x': `${Math.cos(angle) * radius}px`, '--y': `${Math.sin(angle) * radius}px`,
            '--r': `${index * 37 + 90}deg`, '--d': `${radius}px`,
            animation: `board-${scene.motion} 2s ease-out ${(index % 5) * 0.1}s both`,
          } as CSSProperties}>{scene.emojis[index % scene.emojis.length]}</span>
        );
      })}
    </div>
  );
}

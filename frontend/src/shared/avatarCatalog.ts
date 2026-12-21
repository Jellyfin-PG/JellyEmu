export interface AvatarPreset {
  id: string;
  label: string;
  animated?: boolean;
  bg: string;
  svg: string;
}

export interface AvatarBorderPreset {
  id: string;
  label: string;
  animated?: boolean;
  previewStyle: string;
  svg: string;
}

export const AVATAR_PRESETS: AvatarPreset[] = [
  {
    id: 'default',
    label: 'Jellyfin Default',
    bg: 'transparent',
    svg: ''
  },
  {
    id: 'gamer-pad',
    label: 'Pro Controller',
    bg: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M16 24C11.5 24 8 28.5 8 36C8 43 11.5 47 15.5 47C18.5 47 20.5 43.5 22.5 40H41.5C43.5 43.5 45.5 47 48.5 47C52.5 47 56 43 56 36C56 28.5 52.5 24 48 24H16Z" fill="#e2e8f0"/>
      <path d="M19 29V37M15 33H23" stroke="#0f172a" stroke-width="3" stroke-linecap="round"/>
      <circle cx="43" cy="30" r="2.2" fill="#f59e0b"/>
      <circle cx="47" cy="34" r="2.2" fill="#ef4444"/>
      <circle cx="43" cy="38" r="2.2" fill="#10b981"/>
      <circle cx="39" cy="34" r="2.2" fill="#3b82f6"/>
    </svg>`
  },
  {
    id: 'crt-buddy',
    label: 'CRT Buddy',
    animated: true,
    bg: 'linear-gradient(135deg, #090d16 0%, #172554 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="11" y="14" width="42" height="34" rx="7" fill="#334155" stroke="#94a3b8" stroke-width="2.5"/>
      <rect x="16" y="19" width="32" height="23" rx="4" fill="#0f172a"/>
      <line x1="17" y1="30" x2="47" y2="30" stroke="#38bdf8" stroke-width="1.2" opacity="0.45" class="je-anim-scan"/>
      <g class="je-anim-blink">
        <rect x="23" y="27" width="4" height="7" rx="2" fill="#38bdf8"/>
        <rect x="37" y="27" width="4" height="7" rx="2" fill="#38bdf8"/>
      </g>
      <path d="M27 37Q32 40 37 37" stroke="#38bdf8" stroke-width="2" stroke-linecap="round"/>
      <circle cx="44" cy="45" r="1.4" fill="#22c55e" class="je-anim-flicker"/>
      <rect x="24" y="49" width="16" height="4" rx="2" fill="#64748b"/>
    </svg>`
  },
  {
    id: 'pixel-heart',
    label: '8-Bit Heart',
    animated: true,
    bg: 'linear-gradient(135deg, #3b0764 0%, #7f1d1d 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <g class="je-anim-pulse">
        <path d="M32 50L14 33C10 29 10 21 15 17C19 14 26 15 32 21C38 15 45 14 49 17C54 21 54 29 50 33L32 50Z" fill="#fb7185" stroke="#ffe4e6" stroke-width="2.5"/>
        <path d="M18 22C16.5 23.5 16.5 26 17.5 28" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>
      </g>
    </svg>`
  },
  {
    id: 'retro-cart',
    label: 'Gold Cart',
    bg: 'linear-gradient(135deg, #451a03 0%, #78350f 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M17 12H47V50H17V12Z" fill="#fbbf24" stroke="#fef3c7" stroke-width="2"/>
      <rect x="21" y="16" width="22" height="19" rx="2" fill="#1e293b"/>
      <rect x="24" y="20" width="16" height="4" rx="1" fill="#38bdf8"/>
      <rect x="24" y="27" width="11" height="3" rx="1" fill="#94a3b8"/>
      <path d="M22 44H42M22 48H42" stroke="#92400e" stroke-width="2"/>
    </svg>`
  },
  {
    id: 'golden-trophy',
    label: 'Champion',
    animated: true,
    bg: 'linear-gradient(135deg, #1f1606 0%, #422006 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <g class="je-anim-wiggle">
        <path d="M21 15H43V27C43 33.5 38 38.5 32 38.5C26 38.5 21 33.5 21 27V15Z" fill="#fbbf24" stroke="#fef08a" stroke-width="2"/>
        <path d="M25 19V27C25 30 27 32.5 29 33.5" stroke="#fef9c3" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M21 18H14C14 25 16.5 28.5 21 28.5M43 18H50C50 25 47.5 28.5 43 28.5" stroke="#fbbf24" stroke-width="2.5" stroke-linecap="round"/>
        <rect x="29" y="38.5" width="6" height="7.5" fill="#f59e0b"/>
        <rect x="22" y="46" width="20" height="5" rx="2" fill="#fbbf24"/>
      </g>
      <g class="je-anim-shimmer">
        <path d="M13 13L14.5 16.5L18 18L14.5 19.5L13 23L11.5 19.5L8 18L11.5 16.5Z" fill="#fef08a"/>
        <path d="M51 11L52.2 14L55 15.2L52.2 16.4L51 19.4L49.8 16.4L47 15.2L49.8 14Z" fill="#fef08a"/>
      </g>
    </svg>`
  },
  {
    id: 'arcade-stick',
    label: 'Arcade Stick',
    animated: true,
    bg: 'linear-gradient(135deg, #064e3b 0%, #022c22 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="10" y="35" width="44" height="16" rx="4" fill="#1e293b" stroke="#34d399" stroke-width="2"/>
      <g class="je-anim-sway">
        <rect x="22" y="23" width="4" height="12" rx="2" fill="#cbd5e1"/>
        <circle cx="24" cy="19" r="6" fill="#ef4444" stroke="#fecaca" stroke-width="1.5"/>
        <circle cx="22" cy="17" r="1.8" fill="#fca5a5"/>
      </g>
      <circle cx="38" cy="41" r="3" fill="#38bdf8" class="je-anim-flicker"/>
      <circle cx="46" cy="41" r="3" fill="#fbbf24"/>
      <circle cx="42" cy="46" r="3" fill="#34d399"/>
    </svg>`
  },
  {
    id: 'star-runner',
    label: 'Star Pilot',
    animated: true,
    bg: 'linear-gradient(135deg, #0f172a 0%, #312e81 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="15" cy="18" r="1.5" fill="#e0e7ff"/>
      <circle cx="49" cy="15" r="1.5" fill="#fde68a"/>
      <circle cx="51" cy="46" r="1.5" fill="#e0e7ff"/>
      <g class="je-anim-float">
        <path d="M32 12L43 44L32 38L21 44L32 12Z" fill="#38bdf8" stroke="#e0f2fe" stroke-width="2" stroke-linejoin="round"/>
        <path d="M28 43L32 52L36 43" fill="#f97316"/>
      </g>
    </svg>`
  },
  {
    id: 'cyber-visor',
    label: 'Cyber Visor',
    animated: true,
    bg: 'linear-gradient(135deg, #09090b 0%, #0e7490 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="32" cy="34" r="18" fill="#1e293b" stroke="#22d3ee" stroke-width="2"/>
      <path d="M22 20L26 24M42 20L38 24" stroke="#06b6d4" stroke-width="1.5" stroke-linecap="round"/>
      <g class="je-anim-glitch">
        <path d="M16 28H48L44 37H20L16 28Z" fill="#06b6d4" stroke="#cffafe" stroke-width="2"/>
        <line x1="21" y1="32.5" x2="43" y2="32.5" stroke="#ecfeff" stroke-width="1.2" opacity="0.8"/>
      </g>
      <path d="M25 44H39" stroke="#94a3b8" stroke-width="2.5" stroke-linecap="round"/>
    </svg>`
  },
  {
    id: 'knight-helm',
    label: 'Pixel Knight',
    bg: 'linear-gradient(135deg, #1e1b4b 0%, #3730a3 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M20 20C20 14 44 14 44 20V44C44 48 38 51 32 51C26 51 20 48 20 44V20Z" fill="#cbd5e1" stroke="#f8fafc" stroke-width="2"/>
      <path d="M28 10L36 10L34 18H30L28 10Z" fill="#ef4444"/>
      <rect x="23" y="27" width="18" height="5" rx="1.5" fill="#0f172a"/>
      <rect x="26" y="28.5" width="4" height="2" fill="#38bdf8"/>
      <rect x="34" y="28.5" width="4" height="2" fill="#38bdf8"/>
      <path d="M32 34V47" stroke="#64748b" stroke-width="2"/>
    </svg>`
  },
  {
    id: 'ghost-byte',
    label: 'Arcade Ghost',
    animated: true,
    bg: 'linear-gradient(135deg, #1e1b4b 0%, #581c87 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <g class="je-anim-bounce">
        <path d="M16 32C16 20 23 13 32 13C41 13 48 20 48 32V49L42 44L37 49L32 44L27 49L22 44L16 49V32Z" fill="#a855f7" stroke="#f3e8ff" stroke-width="2"/>
        <circle cx="26" cy="29" r="3.5" fill="#fff"/>
        <circle cx="38" cy="29" r="3.5" fill="#fff"/>
        <circle cx="27" cy="29" r="1.6" fill="#0f172a"/>
        <circle cx="39" cy="29" r="1.6" fill="#0f172a"/>
      </g>
    </svg>`
  },
  {
    id: 'dragon-gem',
    label: 'Power Gem',
    animated: true,
    bg: 'linear-gradient(135deg, #064e3b 0%, #0f766e 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <g class="je-anim-hue">
        <polygon points="32,10 50,24 44,50 20,50 14,24" fill="#34d399" stroke="#d1fae5" stroke-width="2.5"/>
        <polygon points="32,18 42,27 38,43 26,43 22,27" fill="#6ee7b7" class="je-anim-shimmer"/>
        <line x1="32" y1="10" x2="32" y2="18" stroke="#ecfdf5" stroke-width="1.5"/>
        <line x1="14" y1="24" x2="22" y2="27" stroke="#ecfdf5" stroke-width="1.5"/>
        <line x1="50" y1="24" x2="42" y2="27" stroke="#ecfdf5" stroke-width="1.5"/>
      </g>
    </svg>`
  },
  {
    id: 'handheld-pocket',
    label: 'Pocket Boy',
    animated: true,
    bg: 'linear-gradient(135deg, #334155 0%, #1e293b 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="18" y="10" width="28" height="44" rx="4" fill="#e2e8f0" stroke="#94a3b8" stroke-width="2"/>
      <rect x="22" y="14" width="20" height="16" rx="2" fill="#84cc16" stroke="#365314" stroke-width="2"/>
      <rect x="26" y="19" width="12" height="2.5" rx="1" fill="#365314" class="je-anim-scan"/>
      <circle cx="20" cy="21" r="1.2" fill="#ef4444" class="je-anim-flicker"/>
      <path d="M26 37V43M23 40H29" stroke="#1e293b" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="40" cy="38" r="2.2" fill="#be123c"/>
      <circle cx="36" cy="42" r="2.2" fill="#be123c"/>
    </svg>`
  },
  {
    id: 'cd-disc',
    label: 'Dream Disc',
    animated: true,
    bg: 'linear-gradient(135deg, #0c4a6e 0%, #1e3a8a 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <g class="je-anim-spin">
        <circle cx="32" cy="32" r="20" fill="#e0f2fe" stroke="#38bdf8" stroke-width="2"/>
        <path d="M32 12A20 20 0 0 1 52 32H32Z" fill="#7dd3fc"/>
        <path d="M32 52A20 20 0 0 1 12 32H32Z" fill="#c084fc"/>
        <circle cx="32" cy="32" r="6" fill="#0f172a" stroke="#fff" stroke-width="2"/>
      </g>
    </svg>`
  },
  {
    id: 'flaming-dice',
    label: 'RNG Cube',
    bg: 'linear-gradient(135deg, #7c2d12 0%, #450a0a 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="15" y="15" width="34" height="34" rx="7" fill="#f8fafc" stroke="#fb923c" stroke-width="2.5"/>
      <circle cx="24" cy="24" r="3" fill="#0f172a"/>
      <circle cx="40" cy="24" r="3" fill="#0f172a"/>
      <circle cx="32" cy="32" r="3" fill="#ef4444"/>
      <circle cx="24" cy="40" r="3" fill="#0f172a"/>
      <circle cx="40" cy="40" r="3" fill="#0f172a"/>
    </svg>`
  },
  {
    id: 'mecha-bot',
    label: 'Mecha Core',
    animated: true,
    bg: 'linear-gradient(135deg, #18181b 0%, #3f3f46 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <line x1="32" y1="8" x2="32" y2="14" stroke="#facc15" stroke-width="2.2"/>
      <circle cx="32" cy="7" r="2" fill="#ef4444" class="je-anim-flicker"/>
      <path d="M18 22L24 14H40L46 22V44L39 50H25L18 44V22Z" fill="#71717a" stroke="#e4e4e7" stroke-width="2"/>
      <g class="je-anim-glitch">
        <polygon points="22,29 30,32 22,35" fill="#facc15"/>
        <polygon points="42,29 34,32 42,35" fill="#facc15"/>
      </g>
      <path d="M26 42H38" stroke="#18181b" stroke-width="3" stroke-linecap="round"/>
    </svg>`
  },
  {
    id: 'pixel-alien',
    label: 'Space Invader',
    animated: true,
    bg: 'linear-gradient(135deg, #090d16 0%, #1e1b4b 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <g class="je-anim-bounce">
        <path d="M20 18H24V22H20V18ZM40 18H44V22H40V18ZM24 22H40V26H44V30H48V40H44V34H40V42H34V38H30V42H24V34H20V40H16V30H20V26H24V22Z" fill="#4ade80"/>
        <rect x="24" y="28" width="4" height="4" fill="#090d16"/>
        <rect x="36" y="28" width="4" height="4" fill="#090d16"/>
      </g>
      <rect x="30.5" y="45" width="3" height="7" rx="1.5" fill="#facc15" class="je-anim-flicker"/>
    </svg>`
  },
  {
    id: 'golden-ring',
    label: 'Sonic Ring',
    animated: true,
    bg: 'linear-gradient(135deg, #1d4ed8 0%, #0f172a 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="32" cy="32" r="18" stroke="#d97706" stroke-width="7"/>
      <circle cx="32" cy="32" r="18" stroke="#fbbf24" stroke-width="5"/>
      <g class="je-anim-spin">
        <circle cx="32" cy="32" r="18" stroke="#fef08a" stroke-width="2.2" stroke-dasharray="14 26"/>
      </g>
      <circle cx="48" cy="18" r="2.2" fill="#fef08a" class="je-anim-shimmer"/>
      <circle cx="16" cy="46" r="1.8" fill="#fef08a" class="je-anim-shimmer"/>
    </svg>`
  },
  {
    id: 'power-mushroom',
    label: '1-Up Cap',
    bg: 'linear-gradient(135deg, #14532d 0%, #052e16 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M14 34C14 20 22 14 32 14C42 14 50 20 50 34H14Z" fill="#ef4444" stroke="#7f1d1d" stroke-width="2"/>
      <circle cx="24" cy="24" r="4.5" fill="#fff"/>
      <circle cx="40" cy="24" r="4.5" fill="#fff"/>
      <circle cx="32" cy="18" r="3.5" fill="#fff"/>
      <rect x="21" y="34" width="22" height="15" rx="6" fill="#fef3c7" stroke="#d97706" stroke-width="1.8"/>
      <rect x="27" y="38" width="2.5" height="5" rx="1" fill="#18181b"/>
      <rect x="34.5" y="38" width="2.5" height="5" rx="1" fill="#18181b"/>
    </svg>`
  },
  {
    id: 'pixel-sword',
    label: 'Hero Blade',
    bg: 'linear-gradient(135deg, #1e293b 0%, #312e81 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M48 12L52 16L28 40L24 36L48 12Z" fill="#e2e8f0" stroke="#94a3b8" stroke-width="1.5"/>
      <path d="M20 32L32 44L29 47L17 35L20 32Z" fill="#fbbf24" stroke="#92400e" stroke-width="1.5"/>
      <path d="M21 43L15 49L18 52L24 46Z" fill="#78350f"/>
    </svg>`
  },
  {
    id: 'magic-potion',
    label: 'Mana Flask',
    animated: true,
    bg: 'linear-gradient(135deg, #083344 0%, #172554 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="26" y="13" width="12" height="5" rx="1.5" fill="#d97706"/>
      <path d="M26 18H38V24L48 39C49.5 42 47.5 49 42 49H22C16.5 49 14.5 42 16 39L26 24V18Z" fill="#0369a1" stroke="#bae6fd" stroke-width="2"/>
      <path d="M21 33L43 33L47.5 40C48.5 42.5 46.8 48.5 42 48.5H22C17.2 48.5 15.5 42.5 16.5 40L21 33Z" fill="#0ea5e9"/>
      <circle cx="26" cy="43" r="2.4" fill="#e0f2fe" class="je-anim-bubble-1"/>
      <circle cx="33" cy="45" r="2.1" fill="#bae6fd" class="je-anim-bubble-2"/>
      <circle cx="39" cy="42" r="2.3" fill="#e0f2fe" class="je-anim-bubble-3"/>
      <circle cx="30" cy="40" r="1.6" fill="#ffffff" class="je-anim-bubble-2"/>
    </svg>`
  },
  {
    id: 'warp-star',
    label: 'Star Power',
    animated: true,
    bg: 'linear-gradient(135deg, #4c1d95 0%, #1e1b4b 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <g class="je-anim-hue">
        <g class="je-anim-wiggle">
          <polygon points="32,12 38,24 51,26 41,35 44,48 32,42 20,48 23,35 13,26 26,24" fill="#fde047" stroke="#f59e0b" stroke-width="2" stroke-linejoin="round"/>
          <rect x="28" y="26" width="2.5" height="6" rx="1" fill="#18181b"/>
          <rect x="33.5" y="26" width="2.5" height="6" rx="1" fill="#18181b"/>
        </g>
      </g>
    </svg>`
  },
  {
    id: 'crt-skull',
    label: 'Boss Skull',
    animated: true,
    bg: 'linear-gradient(135deg, #27272a 0%, #09090b 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <g class="je-anim-glitch">
        <path d="M18 28C18 19 24 14 32 14C40 14 46 19 46 28C46 34 43 38 40 40V48H24V40C21 38 18 34 18 28Z" fill="#e4e4e7"/>
        <path d="M28 43V48M32 43V48M36 43V48" stroke="#18181b" stroke-width="2"/>
      </g>
      <g class="je-anim-flicker">
        <circle cx="26" cy="29" r="3.5" fill="#ef4444"/>
        <circle cx="38" cy="29" r="3.5" fill="#ef4444"/>
      </g>
    </svg>`
  },
  {
    id: 'floppy-disk',
    label: '3.5" Floppy',
    bg: 'linear-gradient(135deg, #1e3a8a 0%, #0f172a 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M14 14H44L50 20V50H14V14Z" fill="#3b82f6" stroke="#93c5fd" stroke-width="2"/>
      <rect x="22" y="14" width="18" height="13" fill="#cbd5e1"/>
      <rect x="33" y="16" width="4" height="9" fill="#334155"/>
      <rect x="20" y="33" width="24" height="15" rx="2" fill="#f8fafc"/>
      <line x1="24" y1="39" x2="40" y2="39" stroke="#94a3b8" stroke-width="2"/>
      <line x1="24" y1="44" x2="36" y2="44" stroke="#94a3b8" stroke-width="2"/>
    </svg>`
  },
  {
    id: 'cassette-tape',
    label: 'Mix Tape',
    animated: true,
    bg: 'linear-gradient(135deg, #701a75 0%, #3b0764 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="11" y="19" width="42" height="26" rx="4" fill="#18181b" stroke="#e879f9" stroke-width="2"/>
      <rect x="16" y="24" width="32" height="12" rx="2" fill="#f472b6"/>
      <g class="je-anim-spin">
        <circle cx="23" cy="30" r="3.5" fill="#18181b" stroke="#fff" stroke-width="1.2"/>
      </g>
      <g class="je-anim-spin">
        <circle cx="41" cy="30" r="3.5" fill="#18181b" stroke="#fff" stroke-width="1.2"/>
      </g>
      <path d="M18 45L21 40H43L46 45" stroke="#a1a1aa" stroke-width="2"/>
    </svg>`
  },
  {
    id: 'vault-gear',
    label: 'Vault Gear',
    animated: true,
    bg: 'linear-gradient(135deg, #0c1e38 0%, #071324 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <g class="je-anim-spin">
        <circle cx="32" cy="32" r="18.5" stroke="#facc15" stroke-width="5.5"/>
        <polygon points="27.8,11.5 36.2,11.5 34.8,4.5 29.2,4.5" fill="#facc15"/>
        <polygon points="27.8,11.5 36.2,11.5 34.8,4.5 29.2,4.5" fill="#facc15" transform="rotate(30 32 32)"/>
        <polygon points="27.8,11.5 36.2,11.5 34.8,4.5 29.2,4.5" fill="#facc15" transform="rotate(60 32 32)"/>
        <polygon points="27.8,11.5 36.2,11.5 34.8,4.5 29.2,4.5" fill="#facc15" transform="rotate(90 32 32)"/>
        <polygon points="27.8,11.5 36.2,11.5 34.8,4.5 29.2,4.5" fill="#facc15" transform="rotate(120 32 32)"/>
        <polygon points="27.8,11.5 36.2,11.5 34.8,4.5 29.2,4.5" fill="#facc15" transform="rotate(150 32 32)"/>
        <polygon points="27.8,11.5 36.2,11.5 34.8,4.5 29.2,4.5" fill="#facc15" transform="rotate(180 32 32)"/>
        <polygon points="27.8,11.5 36.2,11.5 34.8,4.5 29.2,4.5" fill="#facc15" transform="rotate(210 32 32)"/>
        <polygon points="27.8,11.5 36.2,11.5 34.8,4.5 29.2,4.5" fill="#facc15" transform="rotate(240 32 32)"/>
        <polygon points="27.8,11.5 36.2,11.5 34.8,4.5 29.2,4.5" fill="#facc15" transform="rotate(270 32 32)"/>
        <polygon points="27.8,11.5 36.2,11.5 34.8,4.5 29.2,4.5" fill="#facc15" transform="rotate(300 32 32)"/>
        <polygon points="27.8,11.5 36.2,11.5 34.8,4.5 29.2,4.5" fill="#facc15" transform="rotate(330 32 32)"/>
      </g>
      <circle cx="32" cy="32" r="15" fill="#0c1e38"/>
      <g class="je-anim-shimmer">
        <circle cx="32" cy="32" r="2.6" fill="#4ade80"/>
        <path d="M29.75 28.10 L25.75 21.17 A12.5 12.5 0 0 1 38.25 21.17 L34.25 28.10 A4.5 4.5 0 0 0 29.75 28.10 Z" fill="#4ade80"/>
        <path d="M29.75 28.10 L25.75 21.17 A12.5 12.5 0 0 1 38.25 21.17 L34.25 28.10 A4.5 4.5 0 0 0 29.75 28.10 Z" fill="#4ade80" transform="rotate(120 32 32)"/>
        <path d="M29.75 28.10 L25.75 21.17 A12.5 12.5 0 0 1 38.25 21.17 L34.25 28.10 A4.5 4.5 0 0 0 29.75 28.10 Z" fill="#4ade80" transform="rotate(240 32 32)"/>
      </g>
    </svg>`
  },
  {
    id: 'golden-coin',
    label: 'Arcade Token',
    bg: 'linear-gradient(135deg, #78350f 0%, #451a03 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="32" cy="32" r="19" fill="#fbbf24" stroke="#fef08a" stroke-width="2.5"/>
      <circle cx="32" cy="32" r="14" stroke="#d97706" stroke-width="2" stroke-dasharray="4 3"/>
      <rect x="29" y="21" width="6" height="22" rx="3" fill="#b45309"/>
    </svg>`
  },
  {
    id: 'big-daddy',
    label: 'Rapture Diver',
    animated: true,
    bg: 'linear-gradient(135deg, #042f2e 0%, #0f172a 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="13" cy="20" r="2" fill="#99f6e4" opacity="0.65" class="je-anim-float"/>
      <circle cx="51" cy="16" r="1.5" fill="#99f6e4" opacity="0.55" class="je-anim-float"/>
      <circle cx="32" cy="32" r="18" fill="#b45309" stroke="#fde68a" stroke-width="2"/>
      <path d="M18 46 H46 L42 52 H22 Z" fill="#78350f" stroke="#fbbf24" stroke-width="1.5"/>
      <circle cx="32" cy="31" r="10.5" fill="#0f172a" stroke="#fbbf24" stroke-width="2"/>
      <circle cx="32" cy="31" r="8" fill="#22d3ee" opacity="0.85" class="je-anim-shimmer"/>
      <path d="M32 21 V41 M22 31 H42" stroke="#78350f" stroke-width="2"/>
      <circle cx="20" cy="22" r="2.2" fill="#0f172a" stroke="#fbbf24" stroke-width="1"/>
      <circle cx="44" cy="22" r="2.2" fill="#0f172a" stroke="#fbbf24" stroke-width="1"/>
    </svg>`
  }
];

export const AVATAR_BORDERS: AvatarBorderPreset[] = [
  { id: 'none', label: 'None', previewStyle: '', svg: '' },
  {
    id: 'xbox-neon',
    label: 'Xbox 360 Ring',
    animated: true,
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="39" stroke="#18181b" stroke-width="6"/>
      <g class="je-anim-spin">
        <path d="M50 11 A39 39 0 0 1 87 38" stroke="#4ade80" stroke-width="4.5" stroke-linecap="round"/>
        <path d="M87 62 A39 39 0 0 1 50 89" stroke="#22c55e" stroke-width="4.5" stroke-linecap="round"/>
        <path d="M50 89 A39 39 0 0 1 13 62" stroke="#16a34a" stroke-width="3" stroke-linecap="round" stroke-dasharray="6 5"/>
        <path d="M13 38 A39 39 0 0 1 50 11" stroke="#86efac" stroke-width="4.5" stroke-linecap="round"/>
      </g>
      <circle cx="50" cy="50" r="36.5" stroke="#d4d4d8" stroke-width="1.2" opacity="0.7"/>
      <circle cx="50" cy="11" r="2.2" fill="#86efac" class="je-anim-flicker"/>
    </svg>`
  },
  {
    id: 'gold-master',
    label: 'Mastery Crown',
    animated: true,
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="38.5" stroke="#b45309" stroke-width="4.5"/>
      <circle cx="50" cy="50" r="38.5" stroke="#fbbf24" stroke-width="2"/>
      <path d="M14 70 C8 58 8 42 14 30" stroke="#fde047" stroke-width="2.2" stroke-linecap="round"/>
      <path d="M86 70 C92 58 92 42 86 30" stroke="#fde047" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="10" cy="50" r="2.2" fill="#fde047"/>
      <circle cx="90" cy="50" r="2.2" fill="#fde047"/>
      <g class="je-anim-shimmer">
        <path d="M35 16 L39 4 L46 11 L50 2 L54 11 L61 4 L65 16 Z" fill="#fbbf24" stroke="#78350f" stroke-width="1.5" stroke-linejoin="round"/>
        <circle cx="50" cy="11" r="2" fill="#ef4444"/>
        <circle cx="41" cy="12" r="1.4" fill="#38bdf8"/>
        <circle cx="59" cy="12" r="1.4" fill="#38bdf8"/>
      </g>
      <circle cx="50" cy="89" r="2.5" fill="#fde047" class="je-anim-shimmer"/>
    </svg>`
  },
  {
    id: 'rgb-prism',
    label: 'RGB Prism',
    animated: true,
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="je-rgb-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#f43f5e"/>
          <stop offset="25%" stop-color="#f59e0b"/>
          <stop offset="50%" stop-color="#22c55e"/>
          <stop offset="75%" stop-color="#06b6d4"/>
          <stop offset="100%" stop-color="#a855f7"/>
        </linearGradient>
      </defs>
      <g class="je-anim-hue">
        <g class="je-anim-spin">
          <circle cx="50" cy="50" r="39.5" stroke="url(#je-rgb-grad)" stroke-width="4.5"/>
          <polygon points="50,5 53,10 47,10" fill="#fff"/>
          <polygon points="95,50 90,53 90,47" fill="#fff"/>
          <polygon points="50,95 53,90 47,90" fill="#fff"/>
          <polygon points="5,50 10,53 10,47" fill="#fff"/>
        </g>
      </g>
      <circle cx="50" cy="50" r="36.2" stroke="#ffffff" stroke-width="1" opacity="0.45"/>
    </svg>`
  },
  {
    id: 'cyber-cyan',
    label: 'Cyber HUD',
    animated: true,
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="41" stroke="#06b6d4" stroke-width="2" stroke-dasharray="8 4 4 4" class="je-anim-dash"/>
      <g class="je-anim-spin-rev">
        <circle cx="50" cy="50" r="37" stroke="#67e8f9" stroke-width="1.5" stroke-dasharray="18 12"/>
      </g>
      <g class="je-anim-glitch">
        <path d="M18 24 L12 18 L18 12 M82 24 L88 18 L82 12 M18 76 L12 82 L18 88 M82 76 L88 82 L82 88" stroke="#22d3ee" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
      </g>
      <path d="M50 6 V14 M50 86 V94 M6 50 H14 M86 50 H94" stroke="#a5f3fc" stroke-width="2.2" stroke-linecap="round"/>
    </svg>`
  },
  {
    id: 'crimson-pulse',
    label: 'Demon Horns',
    animated: true,
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="38.5" stroke="#450a0a" stroke-width="5"/>
      <circle cx="50" cy="50" r="38.5" stroke="#f43f5e" stroke-width="2.2"/>
      <path d="M26 24 C16 18 13 9 19 4 C22 10 28 14 34 17 Z" fill="#e11d48" stroke="#fda4af" stroke-width="1.3"/>
      <path d="M74 24 C84 18 87 9 81 4 C78 10 72 14 66 17 Z" fill="#e11d48" stroke="#fda4af" stroke-width="1.3"/>
      <g class="je-anim-flicker">
        <polygon points="50,92 46,84 54,84" fill="#fb7185"/>
        <circle cx="24" cy="76" r="2" fill="#fda4af"/>
        <circle cx="76" cy="76" r="2" fill="#fda4af"/>
      </g>
    </svg>`
  },
  {
    id: 'plasma-violet',
    label: 'Void Portal',
    animated: true,
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="38.5" stroke="#581c87" stroke-width="4.5"/>
      <g class="je-anim-spin">
        <path d="M50 9 A41 41 0 0 1 90 42" stroke="#c084fc" stroke-width="3" stroke-linecap="round"/>
        <path d="M50 91 A41 41 0 0 1 10 58" stroke="#e879f9" stroke-width="3" stroke-linecap="round"/>
        <circle cx="90" cy="42" r="2.8" fill="#f0abfc"/>
        <circle cx="10" cy="58" r="2.8" fill="#f0abfc"/>
      </g>
      <g class="je-anim-pulse">
        <path d="M16 20 L18 24 L22 26 L18 28 L16 32 L14 28 L10 26 L14 24 Z" fill="#e879f9"/>
        <path d="M84 68 L86 72 L90 74 L86 76 L84 80 L82 76 L78 74 L82 72 Z" fill="#c084fc"/>
      </g>
    </svg>`
  },
  {
    id: 'emerald-matrix',
    label: 'Circuit Matrix',
    animated: true,
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="38" stroke="#064e3b" stroke-width="4.5"/>
      <circle cx="50" cy="50" r="38" stroke="#10b981" stroke-width="2"/>
      <path d="M22 22 L12 12 H24 M78 22 L88 12 H76 M22 78 L12 88 H24 M78 78 L88 88 H76" stroke="#34d399" stroke-width="2" stroke-linecap="round"/>
      <g class="je-anim-pulse">
        <circle cx="24" cy="12" r="2.3" fill="#6ee7b7"/>
        <circle cx="76" cy="12" r="2.3" fill="#6ee7b7"/>
        <circle cx="24" cy="88" r="2.3" fill="#6ee7b7"/>
        <circle cx="76" cy="88" r="2.3" fill="#6ee7b7"/>
        <rect x="46" y="7" width="8" height="5" rx="1" fill="#10b981" stroke="#a7f3d0" stroke-width="1"/>
        <rect x="46" y="88" width="8" height="5" rx="1" fill="#10b981" stroke="#a7f3d0" stroke-width="1"/>
      </g>
    </svg>`
  },
  {
    id: 'solar-flare',
    label: 'Solar Corona',
    animated: true,
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="38.5" stroke="#fb923c" stroke-width="3.5"/>
      <g class="je-anim-spin">
        <polygon points="50,3 54,12 46,12" fill="#fde047"/>
        <polygon points="50,97 54,88 46,88" fill="#fde047"/>
        <polygon points="3,50 12,46 12,54" fill="#fde047"/>
        <polygon points="97,50 88,46 88,54" fill="#fde047"/>
        <polygon points="17,17 25,21 21,25" fill="#fb923c"/>
        <polygon points="83,17 75,21 79,25" fill="#fb923c"/>
        <polygon points="17,83 25,79 21,75" fill="#fb923c"/>
        <polygon points="83,83 75,79 79,75" fill="#fb923c"/>
      </g>
      <circle cx="50" cy="50" r="36.5" stroke="#fef08a" stroke-width="1" opacity="0.8"/>
    </svg>`
  },
  {
    id: 'famicom-red',
    label: 'Famicom Gold',
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="39" stroke="#991b1b" stroke-width="5.5"/>
      <circle cx="50" cy="50" r="39" stroke="#ef4444" stroke-width="2.5"/>
      <circle cx="50" cy="50" r="36" stroke="#fbbf24" stroke-width="1.5"/>
      <rect x="37" y="7" width="26" height="7" rx="2" fill="#fbbf24" stroke="#78350f" stroke-width="1.2"/>
      <circle cx="14" cy="50" r="2.2" fill="#fbbf24"/>
      <circle cx="86" cy="50" r="2.2" fill="#fbbf24"/>
      <circle cx="50" cy="89" r="2.2" fill="#fbbf24"/>
    </svg>`
  },
  {
    id: 'snes-purple',
    label: '16-Bit ABXY',
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="39" stroke="#4c1d95" stroke-width="5.5"/>
      <circle cx="50" cy="50" r="39" stroke="#a855f7" stroke-width="2.2"/>
      <circle cx="50" cy="11" r="4.2" fill="#3b82f6" stroke="#e2e8f0" stroke-width="1.2"/>
      <circle cx="89" cy="50" r="4.2" fill="#ef4444" stroke="#e2e8f0" stroke-width="1.2"/>
      <circle cx="50" cy="89" r="4.2" fill="#eab308" stroke="#e2e8f0" stroke-width="1.2"/>
      <circle cx="11" cy="50" r="4.2" fill="#22c55e" stroke="#e2e8f0" stroke-width="1.2"/>
    </svg>`
  },
  {
    id: 'crt-amber',
    label: 'CRT Bezel',
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="39.5" stroke="#292524" stroke-width="6"/>
      <circle cx="50" cy="50" r="39.5" stroke="#f59e0b" stroke-width="2"/>
      <rect x="40" y="85" width="20" height="7" rx="2" fill="#1c1917" stroke="#f59e0b" stroke-width="1.2"/>
      <circle cx="56" cy="88.5" r="1.6" fill="#22c55e"/>
      <path d="M22 22 L16 16 M78 22 L84 16" stroke="#fbbf24" stroke-width="2" stroke-linecap="round"/>
    </svg>`
  },
  {
    id: 'ps-cobalt',
    label: 'PS Symbols',
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="39" stroke="#1e3a8a" stroke-width="5"/>
      <circle cx="50" cy="50" r="39" stroke="#3b82f6" stroke-width="2"/>
      <circle cx="50" cy="11" r="5" fill="#0f172a" stroke="#3b82f6" stroke-width="1"/>
      <polygon points="50,7.8 53,13 47,13" stroke="#4ade80" stroke-width="1.4" fill="none"/>
      <circle cx="89" cy="50" r="5" fill="#0f172a" stroke="#3b82f6" stroke-width="1"/>
      <circle cx="89" cy="50" r="2.5" stroke="#f87171" stroke-width="1.4" fill="none"/>
      <circle cx="50" cy="89" r="5" fill="#0f172a" stroke="#3b82f6" stroke-width="1"/>
      <path d="M47.8 86.8 L52.2 91.2 M52.2 86.8 L47.8 91.2" stroke="#60a5fa" stroke-width="1.4" stroke-linecap="round"/>
      <circle cx="11" cy="50" r="5" fill="#0f172a" stroke="#3b82f6" stroke-width="1"/>
      <rect x="8.8" y="47.8" width="4.4" height="4.4" stroke="#f472b6" stroke-width="1.4" fill="none"/>
    </svg>`
  },
  {
    id: 'gameboy-olive',
    label: 'Pocket DMG',
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="39.5" stroke="#4b5563" stroke-width="6"/>
      <circle cx="50" cy="50" r="36.5" stroke="#84cc16" stroke-width="1.8"/>
      <circle cx="11" cy="46" r="2.5" fill="#ef4444"/>
      <path d="M74 80 L80 74 M78 84 L84 78" stroke="#1f2937" stroke-width="2" stroke-linecap="round"/>
      <rect x="34" y="7" width="32" height="5" rx="2.5" fill="#9f1239"/>
    </svg>`
  },
  {
    id: 'arctic-frost',
    label: 'Frost Shards',
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="38.5" stroke="#0284c7" stroke-width="3.5"/>
      <circle cx="50" cy="50" r="38.5" stroke="#bae6fd" stroke-width="1.8"/>
      <polygon points="50,3 54,13 46,13" fill="#e0f2fe" stroke="#38bdf8" stroke-width="1"/>
      <polygon points="50,97 54,87 46,87" fill="#e0f2fe" stroke="#38bdf8" stroke-width="1"/>
      <polygon points="3,50 13,46 13,54" fill="#e0f2fe" stroke="#38bdf8" stroke-width="1"/>
      <polygon points="97,50 87,46 87,54" fill="#e0f2fe" stroke="#38bdf8" stroke-width="1"/>
      <polygon points="18,18 27,20 20,27" fill="#bae6fd"/>
      <polygon points="82,18 73,20 80,27" fill="#bae6fd"/>
      <polygon points="18,82 27,80 20,73" fill="#bae6fd"/>
      <polygon points="82,82 73,80 80,73" fill="#bae6fd"/>
    </svg>`
  },
  {
    id: 'obsidian-steel',
    label: 'Mecha Armor',
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="39" stroke="#334155" stroke-width="5.5"/>
      <circle cx="50" cy="50" r="39" stroke="#94a3b8" stroke-width="1.8"/>
      <path d="M32 10 H68 L64 16 H36 Z" fill="#475569" stroke="#cbd5e1" stroke-width="1.2"/>
      <path d="M32 90 H68 L64 84 H36 Z" fill="#475569" stroke="#cbd5e1" stroke-width="1.2"/>
      <circle cx="15" cy="30" r="2" fill="#e2e8f0"/>
      <circle cx="85" cy="30" r="2" fill="#e2e8f0"/>
      <circle cx="15" cy="70" r="2" fill="#e2e8f0"/>
      <circle cx="85" cy="70" r="2" fill="#e2e8f0"/>
    </svg>`
  },
  {
    id: 'angel-wings',
    label: 'Seraph Wings',
    animated: true,
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="38" stroke="#fde047" stroke-width="2.5"/>
      <ellipse cx="50" cy="8" rx="14" ry="3.5" stroke="#fef08a" stroke-width="2.2" class="je-anim-pulse"/>
      <path d="M13 44 C4 34 4 22 14 18 C11 26 14 33 19 38 C10 38 7 45 14 52 C11 48 13 44 13 44 Z" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.2"/>
      <path d="M87 44 C96 34 96 22 86 18 C89 26 86 33 81 38 C90 38 93 45 86 52 C89 48 87 44 87 44 Z" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.2"/>
    </svg>`
  },
  {
    id: 'dragon-scales',
    label: 'Dragon Crest',
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="38.5" stroke="#065f46" stroke-width="5"/>
      <circle cx="50" cy="50" r="38.5" stroke="#10b981" stroke-width="2"/>
      <polygon points="50,2 55,13 45,13" fill="#fbbf24" stroke="#78350f" stroke-width="1"/>
      <polygon points="28,11 35,19 25,21" fill="#10b981" stroke="#a7f3d0" stroke-width="1"/>
      <polygon points="72,11 65,19 75,21" fill="#10b981" stroke="#a7f3d0" stroke-width="1"/>
      <polygon points="28,89 35,81 25,79" fill="#10b981" stroke="#a7f3d0" stroke-width="1"/>
      <polygon points="72,89 65,81 75,79" fill="#10b981" stroke="#a7f3d0" stroke-width="1"/>
    </svg>`
  },
  {
    id: 'neon-synthwave',
    label: 'Synthwave 80s',
    animated: true,
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="je-synth-grad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#f43f5e"/>
          <stop offset="50%" stop-color="#ec4899"/>
          <stop offset="100%" stop-color="#06b6d4"/>
        </linearGradient>
      </defs>
      <circle cx="50" cy="50" r="39" stroke="url(#je-synth-grad)" stroke-width="4.5" class="je-anim-hue"/>
      <g class="je-anim-scan">
        <path d="M12 72 H88 M18 80 H82" stroke="#22d3ee" stroke-width="1.8" stroke-linecap="round"/>
      </g>
      <polygon points="50,6 54,12 46,12" fill="#f472b6" class="je-anim-shimmer"/>
    </svg>`
  },
  {
    id: 'pixel-hearts',
    label: '8-Bit Hearts',
    animated: true,
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="38" stroke="#be123c" stroke-width="3.5"/>
      <g class="je-anim-bounce">
        <path d="M50 15 C46 10 39 11 39 16 C39 20 50 26 50 26 C50 26 61 20 61 16 C61 11 54 10 50 15 Z" transform="translate(0,-7)" fill="#f43f5e" stroke="#fecdd3" stroke-width="1.2"/>
      </g>
      <circle cx="13" cy="50" r="3.5" fill="#fb7185" class="je-anim-shimmer"/>
      <circle cx="87" cy="50" r="3.5" fill="#fb7185" class="je-anim-shimmer"/>
      <circle cx="50" cy="89" r="3.5" fill="#fb7185" class="je-anim-shimmer"/>
    </svg>`
  },
  {
    id: 'arcade-marquee',
    label: 'Arcade Bulbs',
    animated: true,
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="39" stroke="#7f1d1d" stroke-width="6"/>
      <circle cx="50" cy="50" r="39" stroke="#ef4444" stroke-width="2"/>
      <circle cx="50" cy="11" r="2.8" fill="#fef08a" class="je-anim-bulb-a"/>
      <circle cx="89" cy="50" r="2.8" fill="#fef08a" class="je-anim-bulb-a"/>
      <circle cx="50" cy="89" r="2.8" fill="#fef08a" class="je-anim-bulb-a"/>
      <circle cx="11" cy="50" r="2.8" fill="#fef08a" class="je-anim-bulb-a"/>
      <circle cx="77" cy="23" r="2.8" fill="#fbbf24" class="je-anim-bulb-b"/>
      <circle cx="77" cy="77" r="2.8" fill="#fbbf24" class="je-anim-bulb-b"/>
      <circle cx="23" cy="77" r="2.8" fill="#fbbf24" class="je-anim-bulb-b"/>
      <circle cx="23" cy="23" r="2.8" fill="#fbbf24" class="je-anim-bulb-b"/>
    </svg>`
  },
  {
    id: 'cherry-blossom',
    label: 'Sakura Drift',
    animated: true,
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="38" stroke="#f9a8d4" stroke-width="3"/>
      <g class="je-anim-sway">
        <circle cx="22" cy="22" r="4" fill="#fbcfe8"/>
        <circle cx="26" cy="20" r="2.5" fill="#f472b6"/>
        <circle cx="78" cy="78" r="4" fill="#fbcfe8"/>
        <circle cx="74" cy="80" r="2.5" fill="#f472b6"/>
        <circle cx="82" cy="26" r="3" fill="#f9a8d4"/>
        <circle cx="18" cy="74" r="3" fill="#f9a8d4"/>
      </g>
    </svg>`
  },
  {
    id: 'thunder-bolt',
    label: 'Volt Surge',
    animated: true,
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="38.5" stroke="#ca8a04" stroke-width="4"/>
      <circle cx="50" cy="50" r="38.5" stroke="#fde047" stroke-width="1.8" stroke-dasharray="12 8" class="je-anim-dash"/>
      <g class="je-anim-zap">
        <polygon points="52,2 44,14 50,14 46,23 56,11 50,11" fill="#fef08a" stroke="#ca8a04" stroke-width="0.8"/>
        <polygon points="14,52 2,44 10,44 6,36 18,46 11,46" fill="#fef08a"/>
        <polygon points="86,48 98,56 90,56 94,64 82,54 89,54" fill="#fef08a"/>
      </g>
    </svg>`
  },
  {
    id: 'toxic-hazard',
    label: 'Biohazard',
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <!-- Pass 1: Outer dark outline for ring and drips -->
      <circle cx="50" cy="50" r="38.5" stroke="#365314" stroke-width="6.5"/>
      <path d="M12 48 C11 54 12 60 15 65 C18 60 16 54 14 49 Z" fill="#365314" stroke="#365314" stroke-width="2" stroke-linejoin="round"/>
      <path d="M29 82 C29 89 27 94 31 94 C35 94 33 88 34 84 Z" fill="#365314" stroke="#365314" stroke-width="2" stroke-linejoin="round"/>
      <path d="M47 87 C46 94 46 98 50 98 C54 98 54 94 53 87 Z" fill="#365314" stroke="#365314" stroke-width="2" stroke-linejoin="round"/>
      <path d="M66 83 C66 90 65 93 68.5 93 C72 93 70.5 87 70 81 Z" fill="#365314" stroke="#365314" stroke-width="2" stroke-linejoin="round"/>

      <!-- Pass 2: Seamless lime-green fill on top so internal seams disappear -->
      <circle cx="50" cy="50" r="38.5" stroke="#84cc16" stroke-width="4"/>
      <path d="M12 48 C11 54 12 60 15 65 C18 60 16 54 14 49 Z" fill="#84cc16"/>
      <path d="M29 82 C29 89 27 94 31 94 C35 94 33 88 34 84 Z" fill="#84cc16"/>
      <path d="M47 87 C46 94 46 98 50 98 C54 98 54 94 53 87 Z" fill="#84cc16"/>
      <path d="M66 83 C66 90 65 93 68.5 93 C72 93 70.5 87 70 81 Z" fill="#84cc16"/>

      <!-- Gloss highlights & bubbles -->
      <path d="M22 22 C30 14 40 11 50 11 C62 11 72 15 79 23" stroke="#d9f99d" stroke-width="1.5" stroke-linecap="round" opacity="0.85"/>
      <circle cx="50" cy="95" r="1.2" fill="#ecfccb"/>
      <circle cx="19" cy="24" r="2.8" fill="#a3e635" stroke="#365314" stroke-width="1"/>
      <circle cx="82" cy="30" r="2.2" fill="#bef264" stroke="#365314" stroke-width="0.9"/>
      <circle cx="80" cy="69" r="3" fill="#84cc16" stroke="#365314" stroke-width="1"/>
    </svg>`
  },
  {
    id: 'royal-emerald',
    label: 'Emerald Tiara',
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="38.5" stroke="#e2e8f0" stroke-width="3.5"/>
      <circle cx="50" cy="50" r="36.5" stroke="#10b981" stroke-width="1.5"/>
      <polygon points="50,4 56,12 50,17 44,12" fill="#34d399" stroke="#ecfdf5" stroke-width="1.2"/>
      <polygon points="10,50 15,46 19,50 15,54" fill="#34d399"/>
      <polygon points="90,50 85,46 81,50 85,54" fill="#34d399"/>
      <polygon points="50,94 54,89 50,85 46,89" fill="#34d399"/>
    </svg>`
  },
  {
    id: 'steamer-gear',
    label: 'Clockwork',
    animated: true,
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <g class="je-anim-spin">
        <circle cx="50" cy="50" r="40" stroke="#b45309" stroke-width="6" stroke-dasharray="7 6"/>
      </g>
      <circle cx="50" cy="50" r="37.5" stroke="#fbbf24" stroke-width="2.5"/>
      <circle cx="50" cy="50" r="35" stroke="#78350f" stroke-width="1.2"/>
    </svg>`
  },
  {
    id: 'pirate-compass',
    label: 'Corsair',
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="38.5" stroke="#d97706" stroke-width="3.5" stroke-dasharray="4 2"/>
      <polygon points="50,2 54,14 46,14" fill="#fbbf24"/>
      <polygon points="50,98 54,86 46,86" fill="#fbbf24"/>
      <polygon points="2,50 14,46 14,54" fill="#fbbf24"/>
      <polygon points="98,50 86,46 86,54" fill="#fbbf24"/>
      <circle cx="50" cy="50" r="36" stroke="#fef3c7" stroke-width="1" opacity="0.7"/>
    </svg>`
  },
  {
    id: 'galaxy-orbit',
    label: 'Starlight Orbit',
    animated: true,
    previewStyle: '',
    svg: `<svg viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="50" cy="50" r="38" stroke="#6366f1" stroke-width="2.5"/>
      <g class="je-anim-spin">
        <circle cx="50" cy="41" r="0" fill="none"/>
        <circle cx="88" cy="36" r="4.5" fill="#38bdf8" stroke="#e0f2fe" stroke-width="1"/>
        <ellipse cx="88" cy="36" rx="7.5" ry="2" stroke="#bae6fd" stroke-width="1" transform="rotate(-20 88 36)"/>
        <circle cx="14" cy="68" r="2.5" fill="#fde047"/>
      </g>
    </svg>`
  }
];

export function getAvatarPreset(id?: string | null): AvatarPreset {
  return AVATAR_PRESETS.find((p) => p.id === id) || AVATAR_PRESETS[0];
}

export function getAvatarBorder(id?: string | null): AvatarBorderPreset {
  return AVATAR_BORDERS.find((b) => b.id === id) || AVATAR_BORDERS[0];
}

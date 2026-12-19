// Mini Josh's room: a cozy little home seen from a little above, so the
// floor shows. It rots with the stage (light, colours, mess), shows the
// day's slips as props (coffee cups, takeout, envelopes, dusty shoes, wilted
// shelf plants) and fills up with what he has unlocked (lamp, Arlo, bed,
// running shoes, Dash poster, Skydio hoodie). Original art; values come from
// roomLook in src/lib/mini-me-look.ts. No SVG ids, so several can share a
// page.

import {
  NO_SLIPS,
  roomLook,
  stageName,
  type MiniMeSlips,
  type MiniMeUnlocks,
} from "@/lib/mini-me-look";
import { MiniJoshCharacter } from "./mini-josh-character";

const INK = "#2B1D16";

const NONE: MiniMeUnlocks = { lamp: false, arlo: false, bed: false, shoes: false, poster: false, hoodie: false };

/** Floor plank lines that meet towards a point far above the room. */
const PLANKS = [-120, -70, -20, 30, 80, 130, 180, 230, 280, 330, 380, 430, 480].map((x) => ({
  x1: x,
  x2: 180 + (x - 180) * 0.6,
}));

/** Left and right floor edges at a height (the side walls slant out). */
function floorEdges(y: number): [number, number] {
  const k = Math.min(1, Math.max(0, (y - 150) / 46));
  return [36 - 36 * k, 324 + 36 * k];
}

const WALL_DOTS = Array.from({ length: 6 }, (_, row) =>
  Array.from({ length: 13 }, (_, col) => ({ x: 46 + col * 23 + (row % 2) * 11, y: 10 + row * 24 })),
).flat();

export function MiniJoshRoom({
  stage,
  slips = NO_SLIPS,
  unlocks = NONE,
  className,
  title,
}: {
  stage: number;
  slips?: MiniMeSlips;
  unlocks?: MiniMeUnlocks;
  className?: string;
  title?: string;
}) {
  const v = roomLook(stage, slips);
  const closeL = 62 + 14 + 34 * v.curtainClose;
  const closeR = 158 - 14 - 34 * v.curtainClose;
  const showShoes = unlocks.shoes || v.dust > 0;
  return (
    <svg
      viewBox="0 0 360 270"
      className={className}
      role="img"
      aria-label={title ?? `Mini Josh's room, ${stageName(stage)}`}
      strokeLinejoin="round"
      strokeLinecap="round"
      preserveAspectRatio="xMidYMid slice"
    >
      {/* Walls and floor */}
      <polygon points="36,0 324,0 324,150 36,150" fill={v.wall} />
      <g fill={v.wallDot}>
        {WALL_DOTS.map((dot) => (
          <circle key={`${dot.x}-${dot.y}`} cx={dot.x} cy={dot.y} r="2.2" />
        ))}
      </g>
      <polygon points="0,0 36,0 36,150 0,196" fill={v.sideWall} />
      <polygon points="324,0 360,0 360,196 324,150" fill={v.sideWall} />
      <polygon points="0,196 36,150 324,150 360,196 360,270 0,270" fill={v.floor} />
      <g stroke={v.floorLine} strokeWidth="1.6">
        {PLANKS.map((p) => (
          <line key={p.x1} x1={p.x1} y1="270" x2={p.x2} y2="150" />
        ))}
        {[166, 186, 212, 244].map((y) => {
          const [l, r] = floorEdges(y);
          return <line key={y} x1={l} y1={y} x2={r} y2={y} />;
        })}
      </g>
      <polygon points="0,270 0,196 36,150 36,270" fill={v.floor} opacity="0" />
      <rect x="36" y="143" width="288" height="8" fill={v.trim} stroke={INK} strokeWidth="2" />
      <path d="M36 0 L36 150 L0 196 M324 0 L324 150 L360 196" stroke={INK} strokeWidth="2.4" fill="none" />

      {/* Window with an arched top */}
      <path d="M72 100 L72 50 A38 38 0 0 1 148 50 L148 100 Z" fill={v.sky} stroke={INK} strokeWidth="3" />
      <circle cx="128" cy="44" r="10" fill="#FFD25A" stroke="#E8A93A" strokeWidth="2" opacity={v.sun} />
      <g fill="#FFFFFF" opacity={v.cloud}>
        <ellipse cx="92" cy="80" rx="13" ry="6" />
        <ellipse cx="101" cy="75" rx="9" ry="6" />
        <ellipse cx="130" cy="88" rx="10" ry="4.5" />
      </g>
      <g opacity={v.night}>
        <path d="M130 36 A10 10 0 1 0 139 51 A8 8 0 1 1 130 36 Z" fill="#F4E9B8" />
        <circle cx="88" cy="40" r="1.5" fill="#F4E9B8" />
        <circle cx="98" cy="62" r="1.2" fill="#F4E9B8" />
        <circle cx="86" cy="88" r="1.4" fill="#F4E9B8" />
        <circle cx="138" cy="80" r="1.2" fill="#F4E9B8" />
      </g>
      <path d="M110 12 L110 100 M72 68 L148 68" stroke={INK} strokeWidth="3" />
      <rect x="64" y="98" width="92" height="8" rx="3" fill={v.trim} stroke={INK} strokeWidth="2.4" />
      <path d="M58 14 L162 14" stroke={INK} strokeWidth="3.5" />
      <circle cx="58" cy="14" r="3" fill={INK} />
      <circle cx="162" cy="14" r="3" fill={INK} />
      <path
        d={`M60 16 L${closeL} 16 Q${closeL - 6} 64 ${closeL + 2} 112 L60 112 Z`}
        fill={v.curtain}
        stroke={INK}
        strokeWidth="2.4"
      />
      <path
        d={`M160 16 L${closeR} 16 Q${closeR + 6} 64 ${closeR - 2} 112 L160 112 Z`}
        fill={v.curtain}
        stroke={INK}
        strokeWidth="2.4"
      />
      <polygon points="74,106 146,106 214,196 92,196" fill="#FFE9A8" opacity={v.beam} />

      {/* Short sleep: coffee cups pile up on the sill */}
      <g opacity={v.coffee} stroke={INK} strokeWidth="1.8">
        <path d="M76 84 L78 98 L88 98 L90 84 Z" fill="#F1EADB" />
        <path d="M76 88 L90 88" stroke="#8A5A3A" strokeWidth="2.6" />
        <path d="M90 87 q5 0 4 5 q-1 3 -5 3" fill="none" />
        <path d="M94 80 L96 98 L106 98 L108 80 Z" fill="#FBF7EE" />
        <rect x="93" y="77" width="16" height="4" rx="2" fill="#FFFFFF" />
        <path d="M97 88 h8" stroke="#3B7A57" strokeWidth="2.6" />
        <path d="M83 80 q3 -4 0 -8 M101 73 q3 -4 0 -8" stroke="#A39C92" strokeWidth="1.8" fill="none" />
      </g>
      {/* Nothing eaten: takeout box on the sill */}
      <g opacity={v.food} stroke={INK} strokeWidth="1.8">
        <path d="M120 86 L124 98 L144 98 L148 86 Z" fill="#F4F1EA" />
        <path d="M120 86 L134 80 L148 86" fill="#E9E3D6" />
        <path d="M129 86 L129 80 Q134 75 139 80 L139 86" fill="none" strokeWidth="1.4" />
        <path d="M127 91 h14" stroke="#C0533A" strokeWidth="2.6" />
      </g>

      {/* Clock: morning when he's fresh, past midnight when he's rotting */}
      <circle cx="184" cy="36" r="13" fill="#FFFBF2" stroke={INK} strokeWidth="3" />
      <path d="M184 36 L184 28" stroke={INK} strokeWidth="2.6" transform={`rotate(${v.hourRot} 184 36)`} />
      <path d="M184 36 L184 26" stroke={INK} strokeWidth="1.8" transform={`rotate(${v.minRot} 184 36)`} />

      {/* Money not caught up: bills taped to the wall */}
      <g opacity={v.money} stroke={INK} strokeWidth="1.8">
        <rect x="156" y="60" width="24" height="20" rx="1" fill="#FCE49B" transform="rotate(-6 168 70)" />
        <path d="M160 66 h15 M160 71 h10" stroke="#8A6A3E" strokeWidth="1.4" transform="rotate(-6 168 70)" />
        <path d="M160 75 h9" stroke="#C0533A" strokeWidth="2.2" transform="rotate(-6 168 70)" />
        <rect x="170" y="84" width="22" height="18" rx="1" fill="#FCE49B" transform="rotate(7 181 93)" />
        <path d="M174 90 h14 M174 95 h8" stroke="#C0533A" strokeWidth="1.8" transform="rotate(7 181 93)" />
      </g>

      {/* Skydio hoodie on a hook */}
      {unlocks.hoodie ? (
        <g stroke={INK} strokeWidth="2">
          <circle cx="214" cy="98" r="2.5" fill={INK} />
          <path
            d="M204 104 Q214 98 224 104 L230 124 L224 126 L224 140 L204 140 L204 126 L198 124 Z"
            fill="#3E6FA8"
          />
          <path d="M209 104 Q214 112 219 104" fill="#2F5785" />
          <path d="M208 122 h12" stroke="#FFFFFF" strokeWidth="2" />
        </g>
      ) : null}

      {/* Shelf: books and two habit plants */}
      <rect x="236" y="56" width="80" height="6" rx="2" fill="#C98E5A" stroke={INK} strokeWidth="2" />
      <g stroke={INK} strokeWidth="1.8">
        <rect x="240" y="38" width="7" height="18" rx="1" fill="#E07A5F" />
        <rect x="248" y="34" width="8" height="22" rx="1" fill="#F2C14E" />
        <rect x="257" y="40" width="7" height="16" rx="1" fill="#5D9A6B" transform="rotate(10 260 56)" />
        <path d="M274 56 L276 46 L286 46 L288 56 Z" fill="#E59A6C" />
        <path d="M296 56 L298 46 L308 46 L310 56 Z" fill="#7FA6C9" />
        <ellipse cx="277" cy="40" rx="6.5" ry="3.2" fill={v.habit1} transform={`rotate(${v.habit1Droop ? 60 : -25} 281 46)`} />
        <ellipse cx="285" cy="39" rx="6.5" ry="3.2" fill={v.habit1} transform={`rotate(${v.habit1Droop ? 75 : 25} 281 46)`} />
        <ellipse cx="299" cy="40" rx="6.5" ry="3.2" fill={v.habit2} transform={`rotate(${v.habit2Droop ? 60 : -25} 303 46)`} />
        <ellipse cx="307" cy="39" rx="6.5" ry="3.2" fill={v.habit2} transform={`rotate(${v.habit2Droop ? 75 : 25} 303 46)`} />
      </g>
      <g opacity={v.habitDrop} fill="#A88A48" stroke={INK} strokeWidth="1.2">
        <ellipse cx="282" cy="70" rx="4.5" ry="2.2" transform="rotate(30 282 70)" />
        <ellipse cx="304" cy="78" rx="4.5" ry="2.2" transform="rotate(-25 304 78)" />
      </g>

      {/* A little chart he made, or the Dash poster once Dash ships */}
      {unlocks.poster ? (
        <g transform={`rotate(${v.crooked * 8} 300 96)`}>
          <rect x="284" y="72" width="32" height="44" rx="2" fill="#24324A" stroke={INK} strokeWidth="2.4" />
          <path d="M300 82 Q306 90 304 100 L296 100 Q294 90 300 82 Z" fill="#F2C14E" stroke={INK} strokeWidth="1.4" />
          <path d="M297 100 L300 106 L303 100" fill="#E07A5F" />
          <text x="300" y="113" textAnchor="middle" fontSize="7" fontWeight="800" fill="#FFFFFF" fontFamily="system-ui, sans-serif">
            DASH
          </text>
        </g>
      ) : (
        <g transform={`rotate(${v.crooked * 10 - 2} 256 90)`}>
          <rect x="242" y="76" width="30" height="26" rx="2" fill="#FFFBF2" stroke={INK} strokeWidth="2.4" />
          <path d="M247 96 L254 86 L260 91 L267 82" stroke="#5D9A6B" strokeWidth="2" fill="none" />
        </g>
      )}

      {/* Cobwebs in the top corners */}
      <g opacity={v.web} stroke="#E6E3EC" strokeWidth="1" fill="none">
        <path d="M36 0 Q46 14 36 28 M36 0 Q56 8 62 0 M36 0 L56 20 M44 10 Q50 6 52 12 M40 18 Q48 18 50 14" />
        <path d="M324 0 Q314 14 324 28 M324 0 Q304 8 298 0 M324 0 L304 20 M316 10 Q310 6 308 12" />
      </g>

      {/* Bed in the back corner */}
      {unlocks.bed ? (
        <g stroke={INK} strokeWidth="2.4">
          <path d="M40 150 L40 120 Q40 112 48 112 L120 112 Q128 112 128 120 L128 150 Z" fill="#C98E5A" />
          <path d="M34 150 L134 150 L142 186 L26 186 Z" fill="#FFFBF2" />
          <path d="M30 168 L138 168 L142 186 L26 186 Z" fill={v.blanket} />
          <ellipse cx="62" cy="156" rx="18" ry="6" fill="#FFFFFF" />
          <path d="M26 186 L26 194 M142 186 L142 194" strokeWidth="3" />
        </g>
      ) : null}

      {/* Floor lamp, warm while he's well */}
      {unlocks.lamp ? (
        <g>
          <circle cx="336" cy="118" r="44" fill="#FFD98A" opacity={v.lampGlow} />
          <path d="M336 118 L336 198" stroke={INK} strokeWidth="3" />
          <ellipse cx="336" cy="200" rx="12" ry="4" fill="#7C6A5C" stroke={INK} strokeWidth="2" />
          <path d="M322 118 L326 96 L346 96 L350 118 Z" fill="#F7D9A6" stroke={INK} strokeWidth="2.4" />
        </g>
      ) : null}

      {/* Big plant in the corner, wilting with the rot */}
      <g transform="translate(300 160)">
        <path d="M-12 22 L-10 40 L10 40 L12 22 Z" fill="#D9825B" stroke={INK} strokeWidth="2.4" />
        <path d={`M0 22 Q${-2 + 8 * v.plantWilt} 4 ${16 * v.plantWilt} ${-12 + 18 * v.plantWilt}`} stroke={v.stem} strokeWidth="3" fill="none" />
        <ellipse cx="-8" cy="8" rx="10" ry="4.5" fill={v.leaf} stroke={INK} strokeWidth="2" transform={`rotate(${-20 + 60 * v.plantWilt} -2 14)`} />
        <ellipse cx="9" cy="2" rx="10" ry="4.5" fill={v.leaf} stroke={INK} strokeWidth="2" transform={`rotate(${15 + 50 * v.plantWilt} 2 10)`} />
        <ellipse cx="-4" cy="-6" rx="9" ry="4" fill={v.leaf} stroke={INK} strokeWidth="2" transform={`rotate(${-30 + 60 * v.plantWilt} 0 0)`} />
      </g>

      {/* Rug */}
      <ellipse cx="180" cy="238" rx="104" ry="25" fill={v.rug} stroke={INK} strokeWidth="2.4" />
      <ellipse cx="180" cy="238" rx="80" ry="17" fill="none" stroke={v.rugInner} strokeWidth="5" />

      {/* Laundry, then mess, then trash as the rot grows */}
      <g opacity={v.laundry} stroke={INK} strokeWidth="2">
        <path d="M48 214 Q52 198 72 200 Q88 194 100 204 Q110 210 104 216 Z" fill="#8FA6C4" />
        <path d="M60 206 Q72 202 82 208" fill="none" />
        <path d="M84 200 L96 196 L100 206" fill="#E8B04B" />
      </g>
      <g opacity={v.mess} stroke={INK} strokeWidth="2">
        <path d="M86 254 L128 250 L134 262 L92 266 Z" fill="#D9B07A" />
        <path d="M100 254 L118 252" stroke="#B5543C" />
        <rect x="244" y="208" width="7" height="12" rx="2" fill="#C0533A" transform="rotate(70 247 214)" />
        <rect x="262" y="212" width="7" height="12" rx="2" fill="#5E8FB8" />
      </g>
      <g opacity={v.trash} stroke={INK} strokeWidth="2">
        <path d="M8 228 Q4 206 22 204 Q42 204 40 228 Q24 236 8 228 Z" fill="#3D3B44" />
        <path d="M18 204 L22 196 L26 204" fill="none" />
        <path d="M30 236 Q28 218 44 218 Q58 220 56 236 Q42 242 30 236 Z" fill="#4A4852" />
      </g>
      <g opacity={v.floorShrooms} stroke={INK} strokeWidth="1.6">
        <rect x="246" y="236" width="3.5" height="7" rx="1.5" fill="#F1EADB" />
        <path d="M242 238 Q248 229 254 238 Z" fill="#C0533A" />
        <rect x="70" y="232" width="3" height="6" rx="1.5" fill="#F1EADB" />
        <path d="M66 234 Q72 226 78 234 Z" fill="#C0533A" />
      </g>

      {/* Money not caught up: unopened envelopes on the floor */}
      <g opacity={v.money} stroke={INK} strokeWidth="1.8">
        <rect x="232" y="214" width="24" height="15" rx="2" fill="#FBF7EE" transform="rotate(-10 244 221)" />
        <path d="M232 214 L244 223 L256 214" fill="none" transform="rotate(-10 244 221)" />
        <rect x="248" y="220" width="24" height="15" rx="2" fill="#F6E1DC" transform="rotate(8 260 227)" />
        <path d="M248 220 L260 229 L272 220" fill="none" transform="rotate(8 260 227)" />
        <circle cx="270" cy="216" r="6" fill="#D9483A" />
        <path d="M270 213 L270 217 M270 219.5 L270 220" stroke="#FFFFFF" strokeWidth="2.2" />
      </g>

      {/* Running shoes by the door; dusty when he hasn't moved */}
      {showShoes ? (
        <g>
          <path d="M42 252 Q42 242 54 242 L66 247 Q69 254 62 257 L44 257 Z" fill="#E07A5F" stroke={INK} strokeWidth="2" />
          <path d="M44 255 L64 255" stroke="#FFFFFF" strokeWidth="2" />
          <path d="M58 258 Q58 248 70 248 L82 253 Q85 260 78 263 L60 263 Z" fill="#E07A5F" stroke={INK} strokeWidth="2" />
          <path d="M60 261 L80 261" stroke="#FFFFFF" strokeWidth="2" />
          <g opacity={v.dust}>
            <path d="M38 240 L88 238 M42 240 L50 252 M60 239 L58 248 M76 238 L74 250 M42 246 Q62 240 84 244" stroke="#E6E3EC" strokeWidth="1.1" fill="none" />
            <g fill="#C9C3B8">
              <circle cx="48" cy="246" r="1.5" />
              <circle cx="60" cy="244" r="1.2" />
              <circle cx="72" cy="250" r="1.5" />
              <circle cx="80" cy="252" r="1.1" />
            </g>
          </g>
        </g>
      ) : null}

      {/* Nothing eaten: an empty plate on the floor */}
      <g opacity={v.food} stroke={INK} strokeWidth="1.8">
        <ellipse cx="226" cy="258" rx="15" ry="5" fill="#F1EADB" />
        <ellipse cx="226" cy="257.5" rx="9" ry="2.6" fill="none" stroke="#C9BFAE" strokeWidth="1.2" />
        <path d="M218 256 l4 -1 M230 259 l4 -1" stroke="#B5543C" strokeWidth="1.6" />
      </g>

      {/* Arlo on his cushion: perks up when Josh is well */}
      {unlocks.arlo ? (
        <g stroke={INK} strokeWidth="2">
          <ellipse cx="300" cy="246" rx="32" ry="9" fill="#9CC7B4" />
          <path
            d={v.arloSad > 0.5 ? "M322 240 Q334 244 336 250" : "M322 236 Q334 226 332 216"}
            fill="none"
            strokeWidth="3.4"
            stroke="#B9783F"
          />
          <ellipse cx="304" cy="238" rx="22" ry="10" fill="#C98A4E" />
          <ellipse cx="296" cy="242" rx="10" ry="5" fill="#F6E7D2" stroke="none" />
          <circle cx="280" cy={v.arloSad > 0.5 ? 236 : 228} r="10" fill="#C98A4E" />
          <ellipse cx="272" cy={v.arloSad > 0.5 ? 240 : 232} rx="6" ry="4" fill="#F6E7D2" />
          <circle cx="268" cy={v.arloSad > 0.5 ? 239 : 231} r="1.8" fill={INK} stroke="none" />
          <path
            d={v.arloSad > 0.5 ? "M284 228 Q292 236 288 246" : "M284 220 Q294 224 290 236"}
            fill="#7A4A28"
          />
          {v.arloSad > 0.5 ? (
            <path d="M275 234 Q278 236 281 234" fill="none" strokeWidth="1.6" />
          ) : (
            <circle cx="277" cy="226" r="1.6" fill={INK} stroke="none" />
          )}
        </g>
      ) : null}

      {/* Mini Josh */}
      <MiniJoshCharacter stage={stage} slips={slips} box={{ x: 118, y: 106, width: 124, height: 152 }} />

      {/* Night and phone glow */}
      <rect x="0" y="0" width="360" height="270" fill="#0E0C14" opacity={v.dark * 0.6} />
      <circle cx="202" cy="204" r="26" fill="#8FC8FF" opacity={v.screenGlow * 0.16} />
    </svg>
  );
}

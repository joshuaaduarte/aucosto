// Mini Josh himself: a chibi drawing that rots with the stage and shows the
// day's slips. Look values come from characterLook (src/lib/mini-me-look.ts).
// The drawing has no ids, so any number can sit on one page.

import { characterLook, NO_SLIPS, type MiniMeSlips } from "@/lib/mini-me-look";

type Box = { x: number; y: number; width: number; height: number };

export function MiniJoshCharacter({
  stage,
  slips = NO_SLIPS,
  box,
}: {
  stage: number;
  slips?: MiniMeSlips;
  /** Place him inside another SVG (the room); otherwise he fills his parent. */
  box?: Box;
}) {
  const v = characterLook(stage, slips);
  return (
    <svg
      viewBox="0 -6 200 246"
      {...(box ?? { width: "100%", height: "100%" })}
      role="img"
      aria-label={v.label}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <ellipse cx="100" cy="226" rx={v.shadowRx} ry="9" fill={v.shadowFill} />
      <g opacity={v.goo}>
        <path d="M34 228 Q34 212 60 214 Q78 204 100 211 Q126 204 142 214 Q168 212 166 228 Q142 238 100 236 Q58 238 34 228 Z" fill="#879A49" stroke="#55602A" strokeWidth="3" />
        <ellipse cx="62" cy="222" rx="7" ry="2.5" fill="#B4C770" />
        <ellipse cx="140" cy="226" rx="5" ry="2" fill="#B4C770" />
        <circle cx="156" cy="210" r="3" fill="#879A49" stroke="#55602A" strokeWidth="2" />
      </g>
    
      <g transform={`translate(0 ${v.dy}) translate(100 226) scale(${v.sx} ${v.sy}) translate(-100 -226)`}>
        <g opacity={v.legs}>
          <path d="M82 192 L82 214 Q82 220 90 220 Q96 220 96 214 L96 192 Z" fill="#3D4B66" stroke="#2B1D16" strokeWidth="3.5" />
          <path d="M104 192 L104 214 Q104 220 110 220 Q118 220 118 214 L118 192 Z" fill="#3D4B66" stroke="#2B1D16" strokeWidth="3.5" />
          <ellipse cx="87" cy="223" rx="11" ry="6" fill="#4A3426" stroke="#2B1D16" strokeWidth="3.5" />
          <ellipse cx="113" cy="223" rx="11" ry="6" fill="#4A3426" stroke="#2B1D16" strokeWidth="3.5" />
        </g>
    
        <path d="M64 200 Q60 156 100 146 Q140 156 136 200 Q100 208 64 200 Z" fill={v.jacket} stroke="#2B1D16" strokeWidth="3.5" />
        <path d="M118 152 Q136 160 136 200 Q126 203 116 204 Q122 178 118 152 Z" fill={v.jacketShade} />
        <path d="M90 152 L110 152 L106 205 L94 205 Z" fill={v.hoodie} stroke="#2B1D16" strokeWidth="2.5" />
        <path d="M74 150 Q100 132 126 150 Q118 162 100 162 Q82 162 74 150 Z" fill={v.hoodie} stroke="#2B1D16" strokeWidth="3" />
        <path d="M76 150 L91 164 L80 172 Z" fill={v.collar} stroke="#2B1D16" strokeWidth="2.5" />
        <path d="M124 150 L109 164 L120 172 Z" fill={v.collar} stroke="#2B1D16" strokeWidth="2.5" />
        <path d="M96 162 L95 178 M104 162 L105 178" stroke="#F2F2EE" strokeWidth="2.2" />
    
        <path d="M70 160 Q56 178 62 194" stroke="#2B1D16" strokeWidth="17" fill="none" />
        <path d="M70 160 Q56 178 62 194" stroke={v.jacket} strokeWidth="10.5" fill="none" />
        <circle cx="63" cy="197" r="6.5" fill={v.skin} stroke="#2B1D16" strokeWidth="3" />
    
        <g opacity={v.armDown}>
          <path d="M130 160 Q144 178 138 194" stroke="#2B1D16" strokeWidth="17" fill="none" />
          <path d="M130 160 Q144 178 138 194" stroke={v.jacket} strokeWidth="10.5" fill="none" />
          <circle cx="137" cy="197" r="6.5" fill={v.skin} stroke="#2B1D16" strokeWidth="3" />
        </g>
        <g opacity={v.phone}>
          <path d="M130 160 Q148 172 128 178" stroke="#2B1D16" strokeWidth="17" fill="none" />
          <path d="M130 160 Q148 172 128 178" stroke={v.jacket} strokeWidth="10.5" fill="none" />
          <rect x="110" y="160" width="17" height="27" rx="4" fill="#1F2430" stroke="#2B1D16" strokeWidth="2.5" transform="rotate(-14 118 173)" />
          <rect x="113" y="164" width="11" height="18" rx="2" fill="#9BD0FF" transform="rotate(-14 118 173)" />
          <circle cx="124" cy="180" r="6.5" fill={v.skin} stroke="#2B1D16" strokeWidth="3" />
        </g>
        <g opacity={v.hungry} stroke="#B5543C" strokeWidth="3" fill="none">
          <path d="M56 172 q-9 4 0 8 q9 4 0 8 q-9 4 0 8" />
          <path d="M144 172 q9 4 0 8 q-9 4 0 8 q9 4 0 8" />
          <path d="M44 168 q-8 6 0 12 M156 168 q8 6 0 12" />
        </g>
        <path d="M94 180 Q100 173 106 180 Q109 188 100 190 Q91 188 94 180 Z" fill="#8A6A3E" opacity={v.stains} />
        <circle cx="103" cy="196" r="2.5" fill="#8A6A3E" opacity={v.stains} />
        <path d="M118 186 L128 190 M120 192 L127 186" stroke="#5E4A30" strokeWidth="2" opacity={v.stains} />
        <g transform="translate(70 164) scale(0.9)" opacity={v.mold}><path d="M0 0 Q3 -8 11 -5 Q19 -8 19 1 Q24 8 15 12 Q8 17 2 11 Q-6 9 0 0 Z" fill="#A3B85E" stroke="#6E7F35" strokeWidth="2" /><circle cx="6" cy="2" r="1.8" fill="#D3E29A" /><circle cx="13" cy="6" r="1.4" fill="#D3E29A" /><circle cx="9" cy="-2" r="1" fill="#D3E29A" /></g>
        <g opacity={v.goo} fill="#879A49" stroke="#55602A" strokeWidth="2">
          <path d="M70 198 Q74 212 70 218 Q66 212 70 198 Z" />
          <path d="M128 198 Q133 208 129 214 Q125 208 128 198 Z" />
        </g>
    
        <g transform={`translate(0 ${v.headDy}) rotate(${v.headRot} 100 146)`}>
          <ellipse cx="51" cy="100" rx="8" ry="10" fill={v.skin} stroke="#2B1D16" strokeWidth="3.5" />
          <ellipse cx="149" cy="100" rx="8" ry="10" fill={v.skin} stroke="#2B1D16" strokeWidth="3.5" />
          <path d="M52 96 Q50 52 100 48 Q150 52 148 96 Q150 136 100 142 Q50 136 52 96 Z" fill={v.skin} stroke="#2B1D16" strokeWidth="3.5" />
          <path d="M62 120 Q76 140 100 141 Q124 140 138 120 Q130 134 100 136 Q70 134 62 120 Z" fill={v.skinShade} />
          <path d="M70 116 Q100 146 130 116 Q126 134 100 138 Q74 134 70 116 Z" fill="#2B1D16" opacity="0.10" />
          <circle cx="118" cy="122" r="30" fill="#9BD0FF" opacity={v.glow} />
    
          <path d="M50 98 Q40 62 58 44 Q60 22 86 20 Q100 6 120 16 Q146 18 150 46 Q160 68 150 98 Q148 76 136 66 Q132 52 118 56 Q106 44 92 54 Q76 48 70 62 Q58 70 50 98 Z" fill={v.hair} stroke="#2B1D16" strokeWidth="3.5" />
          <path d="M70 34 Q84 22 100 28 M108 22 Q126 20 138 36 M60 56 Q66 44 78 42" stroke={v.hairLight} strokeWidth="3" fill="none" />
          <path d="M92 54 Q96 40 110 38 Q102 46 104 56" fill={v.hair} stroke="#2B1D16" strokeWidth="2.5" />
          <g opacity={v.messy} fill="none">
            <path d="M90 22 Q85 13 90 6 M120 18 Q126 10 134 10" stroke="#2B1D16" strokeWidth="7.5" />
            <path d="M90 22 Q85 13 90 6 M120 18 Q126 10 134 10" stroke={v.hair} strokeWidth="3.5" />
            <path d="M56 50 Q48 46 50 38" stroke="#2B1D16" strokeWidth="6.5" />
            <path d="M56 50 Q48 46 50 38" stroke={v.hair} strokeWidth="2.5" />
          </g>
          <g opacity={v.greasy} stroke={v.hair} strokeWidth="3.5" fill="none">
            <path d="M94 54 Q88 68 93 80" />
            <path d="M106 54 Q113 64 108 74" />
            <path d="M78 60 Q72 70 75 78" />
          </g>
    
          <path d="M70 78 L88 76" stroke="#2B1D16" strokeWidth="4.5" transform={`rotate(${v.browL} 79 77)`} />
          <path d="M112 76 L130 78" stroke="#2B1D16" strokeWidth="4.5" transform={`rotate(${v.browR} 121 77)`} />
    
          <ellipse cx="80" cy="108" rx="11" ry="4.5" fill="#5E4370" opacity={v.hollow} />
          <ellipse cx="120" cy="108" rx="11" ry="4.5" fill="#5E4370" opacity={v.hollow} />
          <ellipse cx="80" cy="96" rx="5.5" ry={v.eyeRy} fill="#2B1D16" />
          <ellipse cx="120" cy="96" rx="5.5" ry={v.eyeRy} fill="#2B1D16" />
          <circle cx="82" cy="93" r="1.8" fill="#FFFFFF" opacity={v.shine} />
          <circle cx="122" cy="93" r="1.8" fill="#FFFFFF" opacity={v.shine} />
          <path d={`M73 ${v.lidY} Q80 ${v.lidCurve} 87 ${v.lidY}`} stroke="#2B1D16" strokeWidth="2.5" fill="none" opacity={v.lids} />
          <path d={`M113 ${v.lidY} Q120 ${v.lidCurve} 127 ${v.lidY}`} stroke="#2B1D16" strokeWidth="2.5" fill="none" opacity={v.lids} />
          <g opacity={v.glazed}>
            <ellipse cx="80" cy="97" rx="8" ry="6.5" fill="#EEEBDD" stroke="#2B1D16" strokeWidth="2" />
            <ellipse cx="120" cy="97" rx="8" ry="6.5" fill="#EEEBDD" stroke="#2B1D16" strokeWidth="2" />
            <circle cx="81" cy="99" r="2" fill="#2B1D16" />
            <circle cx="119" cy="99" r="2" fill="#2B1D16" />
            <path d="M71 97 Q80 87 89 97 Q80 94 71 97 Z" fill={v.skinShade} stroke="#2B1D16" strokeWidth="2" />
            <path d="M111 97 Q120 87 129 97 Q120 94 111 97 Z" fill={v.skinShade} stroke="#2B1D16" strokeWidth="2" />
          </g>
          <g opacity={v.bags} stroke="#6E4E78" strokeWidth="2.4" fill="#9A7AA6" fillOpacity="0.55">
            <path d="M71 104 Q80 112 89 104 Q80 108 71 104 Z" />
            <path d="M111 104 Q120 112 129 104 Q120 108 111 104 Z" />
            <path d="M73 110 Q80 114 87 110 M113 110 Q120 114 127 110" fill="none" strokeWidth="1.6" />
          </g>
    
          <g transform={`rotate(${v.glassesRot} 100 96)`}>
            <g stroke="#6E6A66" strokeWidth="2.4" fill="#FFFFFF" fillOpacity="0.12">
              <circle cx="80" cy="96" r="15" />
              <circle cx="120" cy="96" r="15" />
            </g>
            <path d="M95 95 Q100 91 105 95 M65 94 L53 92 M135 94 L147 92" stroke="#6E6A66" strokeWidth="2.4" fill="none" />
            <g opacity={v.reflect} fill="#9BD0FF">
              <rect x="85" y="85" width="5" height="8" rx="1.5" />
              <rect x="125" y="85" width="5" height="8" rx="1.5" />
            </g>
            <path d="M121 81 L116 92 L123 97 L117 110 M116 92 L107 95 M123 97 L133 99" stroke="#FFFFFF" strokeWidth="1.6" fill="none" opacity={v.crack} />
            <path d="M121 81 L116 92 L123 97 L117 110" stroke="#2B1D16" strokeWidth="0.8" fill="none" opacity={v.crack} />
          </g>
    
          <circle cx="66" cy="114" r="6.5" fill="#EE8A78" opacity={v.blush} />
          <circle cx="134" cy="114" r="6.5" fill="#EE8A78" opacity={v.blush} />
    
          <path d="M100 104 Q104 111 98 113" stroke={v.noseLine} strokeWidth="2.5" fill="none" />
          <path d="M86 120 Q93 114 100 117 Q107 114 114 120 Q107 120.5 100 119.3 Q93 120.5 86 120 Z" fill={v.hair} stroke="#2B1D16" strokeWidth="1.5" />
          <g opacity={v.grin}>
            <path d="M86 123 Q100 125 114 123 Q112 138 100 138 Q88 138 86 123 Z" fill="#7A2E2A" stroke="#2B1D16" strokeWidth="2.5" />
            <path d="M88 124 Q100 126 112 124 L111 128 Q100 130 89 128 Z" fill={v.teethFill} />
            <path d="M93 135 Q100 131 107 135 Q100 138 93 135 Z" fill="#E07B74" />
          </g>
          <path d={`M89 127 Q100 ${v.mouthY} 111 127`} stroke="#2B1D16" strokeWidth="3" fill="none" opacity={v.flatMouth} />
          <g opacity={v.grimace}>
            <path d="M86 123 Q100 120 114 123 L113 133 Q100 136 87 133 Z" fill="#5A2A22" stroke="#2B1D16" strokeWidth="2.5" />
            <path d="M88 124.5 Q100 122 112 124.5 L111.5 131 Q100 133.5 88.5 131 Z" fill="#D9BE48" />
            <path d="M94 123.5 L94 132 M100 122.8 L100 133 M106 123.5 L106 132 M88.5 128 Q100 129.5 111.5 128" stroke="#8C7420" strokeWidth="1.1" fill="none" />
            <path d="M96 126 h2 M102 129 h2" stroke="#7C8E2E" strokeWidth="1.6" />
          </g>
          <g opacity={v.drool}>
            <path d="M108 128 Q111 135 109 140" stroke="#CDE9F2" strokeWidth="3" fill="none" />
            <circle cx="109" cy="142" r="2.6" fill="#CDE9F2" stroke="#7FA9B8" strokeWidth="1" />
          </g>
    
          <g transform="translate(58 112) scale(0.7)" opacity={v.mold}><path d="M0 0 Q3 -8 11 -5 Q19 -8 19 1 Q24 8 15 12 Q8 17 2 11 Q-6 9 0 0 Z" fill="#A3B85E" stroke="#6E7F35" strokeWidth="2" /><circle cx="6" cy="2" r="1.8" fill="#D3E29A" /><circle cx="13" cy="6" r="1.4" fill="#D3E29A" /><circle cx="9" cy="-2" r="1" fill="#D3E29A" /></g>
          <g transform="translate(130 118) scale(0.6)" opacity={v.mold}><path d="M0 0 Q3 -8 11 -5 Q19 -8 19 1 Q24 8 15 12 Q8 17 2 11 Q-6 9 0 0 Z" fill="#A3B85E" stroke="#6E7F35" strokeWidth="2" /><circle cx="6" cy="2" r="1.8" fill="#D3E29A" /><circle cx="13" cy="6" r="1.4" fill="#D3E29A" /><circle cx="9" cy="-2" r="1" fill="#D3E29A" /></g>
          <g transform="translate(104 62) scale(0.55)" opacity={v.mold}><path d="M0 0 Q3 -8 11 -5 Q19 -8 19 1 Q24 8 15 12 Q8 17 2 11 Q-6 9 0 0 Z" fill="#A3B85E" stroke="#6E7F35" strokeWidth="2" /><circle cx="6" cy="2" r="1.8" fill="#D3E29A" /><circle cx="13" cy="6" r="1.4" fill="#D3E29A" /><circle cx="9" cy="-2" r="1" fill="#D3E29A" /></g>
          <g opacity={v.shrooms} stroke="#2B1D16" strokeWidth="2">
            <rect x="128" y="14" width="6" height="16" rx="3" fill="#F1EADB" />
            <path d="M117 18 Q131 -4 145 18 Q131 21 117 18 Z" fill="#C0533A" />
            <circle cx="126" cy="11" r="2" fill="#F1EADB" stroke="none" />
            <circle cx="135" cy="8" r="2.4" fill="#F1EADB" stroke="none" />
            <rect x="111" y="20" width="4" height="10" rx="2" fill="#F1EADB" />
            <path d="M105 22 Q113 10 121 22 Q113 24 105 22 Z" fill="#D9844A" />
            <rect x="143" y="26" width="3" height="8" rx="1.5" fill="#F1EADB" />
            <path d="M139 28 Q144.5 19 150 28 Q144.5 29.5 139 28 Z" fill="#C0533A" />
          </g>
        </g>
      </g>
    
      <g opacity={v.fog} transform="translate(0 -2)">
        <path d="M58 30 Q56 14 72 14 Q78 0 96 4 Q110 -6 124 6 Q142 2 144 18 Q158 22 150 34 Z" fill="#B4B9BF" stroke="#7E848B" strokeWidth="2.5" />
        <path d="M70 34 L66 44 M96 36 L94 48 M124 36 L122 46" stroke="#9AA1A8" strokeWidth="2.5" />
      </g>
      <g opacity={v.stiffMarks} stroke="#C0533A" strokeWidth="2.6" fill="none">
        <path d="M60 150 l-7 -3 l5 -4 l-7 -3 l5 -4" />
        <path d="M140 150 l7 -3 l-5 -4 l7 -3 l-5 -4" />
      </g>
      <g opacity={v.hungry}>
        <ellipse cx="24" cy="34" rx="22" ry="18" fill="#FFFFFF" stroke="#B5543C" strokeWidth="2.4" />
        <circle cx="44" cy="58" r="4" fill="#FFFFFF" stroke="#B5543C" strokeWidth="2" />
        <circle cx="50" cy="68" r="2.4" fill="#FFFFFF" stroke="#B5543C" strokeWidth="1.6" />
        <ellipse cx="24" cy="37" rx="14" ry="6" fill="#F1EADB" stroke="#2B1D16" strokeWidth="2" />
        <ellipse cx="24" cy="36" rx="8" ry="3" fill="none" stroke="#C9BFAE" strokeWidth="1.4" />
        <path d="M6 24 L6 44 M3 24 L3 30 M9 24 L9 30 M3 30 Q6 33 9 30 M42 24 L42 44 M42 24 Q46 28 42 34" stroke="#2B1D16" strokeWidth="1.8" fill="none" />
      </g>
      <g opacity={v.breath} transform={`translate(0 ${v.breathDy})`}>
        <circle cx="124" cy="138" r="6" fill="#B9C76E" stroke="#6E7F35" strokeWidth="1.8" />
        <circle cx="136" cy="130" r="8.5" fill="#B9C76E" stroke="#6E7F35" strokeWidth="1.8" />
        <circle cx="152" cy="124" r="11" fill="#B9C76E" stroke="#6E7F35" strokeWidth="1.8" />
        <circle cx="168" cy="116" r="9" fill="#B9C76E" stroke="#6E7F35" strokeWidth="1.8" />
        <path d="M146 120 l4 4 M156 118 l-3 5 M134 128 l3 3 M166 112 l3 4" stroke="#5E6E2A" strokeWidth="1.8" />
        <path d="M176 104 q4 -6 0 -12 M184 110 q4 -6 0 -12" stroke="#9DB25A" strokeWidth="2.4" fill="none" />
      </g>
      <g opacity={v.zzz}>
        <ellipse cx="176" cy="30" rx="22" ry="18" fill="#FFFFFF" stroke="#5E6B8A" strokeWidth="2.4" />
        <circle cx="156" cy="54" r="4" fill="#FFFFFF" stroke="#5E6B8A" strokeWidth="2" />
        <circle cx="150" cy="64" r="2.4" fill="#FFFFFF" stroke="#5E6B8A" strokeWidth="1.6" />
        <g stroke="#3E4A6E" strokeWidth="3" fill="none">
          <path d="M163 26 h9 l-9 10 h9" />
          <path d="M176 18 h12 l-12 14 h12" />
        </g>
      </g>
      <g opacity={v.stink} stroke="#9DB25A" strokeWidth="3" fill="none">
        <path d="M52 156 Q44 146 52 136 Q60 126 52 116" />
        <path d="M150 152 Q158 142 150 132 Q142 122 150 112" />
        <path d="M38 186 Q32 178 38 170 Q44 162 38 154" />
      </g>
      <g opacity={v.flies}>
        <g transform="translate(164 74) rotate(0)">
          <path d="M-14 8 Q-22 -2 -12 -6 Q-4 -8 -6 2" stroke="#8C9298" strokeWidth="1.4" strokeDasharray="2 3" fill="none" />
          <ellipse cx="-2" cy="-4" rx="4" ry="2.4" fill="#E9F3F8" stroke="#8C9298" strokeWidth="1.2" transform="rotate(-30 -2 -4)" />
          <ellipse cx="3" cy="-4" rx="4" ry="2.4" fill="#E9F3F8" stroke="#8C9298" strokeWidth="1.2" transform="rotate(30 3 -4)" />
          <ellipse cx="0" cy="0" rx="4" ry="3" fill="#2B1D16" />
        </g>
        <g transform="translate(36 112) rotate(-10)">
          <path d="M-14 8 Q-22 -2 -12 -6 Q-4 -8 -6 2" stroke="#8C9298" strokeWidth="1.4" strokeDasharray="2 3" fill="none" />
          <ellipse cx="-2" cy="-4" rx="4" ry="2.4" fill="#E9F3F8" stroke="#8C9298" strokeWidth="1.2" transform="rotate(-30 -2 -4)" />
          <ellipse cx="3" cy="-4" rx="4" ry="2.4" fill="#E9F3F8" stroke="#8C9298" strokeWidth="1.2" transform="rotate(30 3 -4)" />
          <ellipse cx="0" cy="0" rx="4" ry="3" fill="#2B1D16" />
        </g>
        <g transform="translate(156 36) rotate(15)">
          <path d="M-14 8 Q-22 -2 -12 -6 Q-4 -8 -6 2" stroke="#8C9298" strokeWidth="1.4" strokeDasharray="2 3" fill="none" />
          <ellipse cx="-2" cy="-4" rx="4" ry="2.4" fill="#E9F3F8" stroke="#8C9298" strokeWidth="1.2" transform="rotate(-30 -2 -4)" />
          <ellipse cx="3" cy="-4" rx="4" ry="2.4" fill="#E9F3F8" stroke="#8C9298" strokeWidth="1.2" transform="rotate(30 3 -4)" />
          <ellipse cx="0" cy="0" rx="4" ry="3" fill="#2B1D16" />
        </g>
      </g>
      <g opacity={v.sparkle} fill="#F0B429" stroke="#2B1D16" strokeWidth="1.5">
        <path d="M164 36 l3.5 9 l9 3.5 l-9 3.5 l-3.5 9 l-3.5 -9 l-9 -3.5 l9 -3.5 Z" />
        <path d="M34 62 l2.5 6 l6 2.5 l-6 2.5 l-2.5 6 l-2.5 -6 l-6 -2.5 l6 -2.5 Z" />
      </g>
    </svg>
  );
}

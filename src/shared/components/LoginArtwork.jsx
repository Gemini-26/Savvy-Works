// The cartoon pictures the login page shows until an admin uploads a photo.
// Drawn here as SVG, so they weigh next to nothing and stay sharp at any size.

const INK = '#1f2937'

// One standing person in a 200 x 460 box, feet at the bottom. The raised hand
// is at (182, 176); pass what it holds as children.
function Person({ x = 0, y = 0, woman, skin, shade, hair, shirt, overalls, cap, logo, children }) {
  return (
    <g transform={`translate(${x} ${y})`} stroke={INK} strokeWidth="5" strokeLinejoin="round" strokeLinecap="round">
      {/* Long hair sits behind everything */}
      {woman && <path d="M52 74 Q40 150 56 178 H144 Q160 150 148 74 Z" fill={hair} />}
      {/* Boots and legs */}
      <path d="M50 452 V434 Q50 424 62 424 H96 V452 Z M150 452 V434 Q150 424 138 424 H104 V452 Z" fill="#78350f" />
      <path d="M56 290 L60 428 H95 L100 332 L105 428 H140 L144 290 Z" fill={overalls} />
      {/* Resting arm, hand on hip */}
      <path d="M58 194 Q18 220 26 256 Q32 276 58 284" fill="none" strokeWidth="38" />
      <path d="M58 194 Q18 220 26 256 Q32 276 58 284" fill="none" stroke={shirt} strokeWidth="28" />
      <circle cx="58" cy="284" r="14" fill={skin} />
      {/* Body */}
      <path d="M54 196 Q60 176 84 174 H116 Q140 176 146 196 V304 H54 Z" fill={shirt} />
      <path d="M86 160 V178 Q100 192 114 178 V160 Z" fill={shade} />
      <path d="M72 222 H128 V262 H146 V310 H54 V262 H72 Z" fill={overalls} />
      <path d="M76 224 L70 178 M124 224 L130 178" stroke={INK} strokeWidth="15" />
      <path d="M76 224 L70 180 M124 224 L130 180" stroke={overalls} strokeWidth="7" />
      <circle cx="77" cy="230" r="4" fill="#fde047" strokeWidth="2" />
      <circle cx="123" cy="230" r="4" fill="#fde047" strokeWidth="2" />
      <rect x="84" y="238" width="32" height="24" rx="4" fill="#ffffff" strokeWidth="3" />
      <text x="100" y="256" textAnchor="middle" fontSize="18" fontWeight="900" fontFamily="Arial, sans-serif" fill={logo} stroke="none">S</text>
      {/* Tool belt */}
      <rect x="52" y="294" width="96" height="16" rx="3" fill="#92400e" />
      <rect x="60" y="302" width="26" height="30" rx="5" fill="#d97706" />
      <rect x="116" y="302" width="26" height="30" rx="5" fill="#d97706" />
      <rect x="92" y="294" width="16" height="16" rx="2" fill="#fde047" strokeWidth="3" />
      {/* What the raised hand holds, then the arm over it */}
      {children}
      <path d="M142 198 Q172 226 182 180" fill="none" strokeWidth="38" />
      <path d="M142 198 Q172 226 182 180" fill="none" stroke={shirt} strokeWidth="28" />
      <circle cx="182" cy="172" r="16" fill={skin} />
      {/* Head */}
      <circle cx="52" cy="104" r="11" fill={skin} />
      <circle cx="148" cy="104" r="11" fill={skin} />
      <path d="M54 84 Q54 40 100 40 Q146 40 146 84 V112 Q142 166 100 166 Q58 166 54 112 Z" fill={skin} />
      {woman
        ? <path d="M54 104 Q56 78 82 72 H146 V104 Q152 84 148 60 H52 Q48 84 54 104 Z" fill={hair} strokeWidth="4" />
        : <path d="M54 100 V66 H146 V100 L138 78 H62 Z" fill={hair} strokeWidth="4" />}
      {/* Face */}
      <g stroke="none">
        <ellipse cx="80" cy="106" rx="9" ry="11" fill="#ffffff" />
        <ellipse cx="120" cy="106" rx="9" ry="11" fill="#ffffff" />
        <circle cx="82" cy="107" r="5.5" fill={INK} />
        <circle cx="122" cy="107" r="5.5" fill={INK} />
        <circle cx="84" cy="105" r="1.8" fill="#ffffff" />
        <circle cx="124" cy="105" r="1.8" fill="#ffffff" />
        <ellipse cx="68" cy="126" rx="8" ry="5" fill="#ef4444" opacity="0.25" />
        <ellipse cx="132" cy="126" rx="8" ry="5" fill="#ef4444" opacity="0.25" />
      </g>
      <path d="M72 91 Q80 86 88 90 M112 90 Q120 86 128 91" fill="none" stroke={hair} strokeWidth={woman ? 3 : 5} />
      {woman && <path d="M71 101 L65 97 M129 101 L135 97" strokeWidth="3" />}
      <path d="M100 110 Q108 122 98 123" fill="none" stroke={shade} strokeWidth="4" />
      <path d="M82 134 Q100 156 118 134 Z" fill="#ffffff" strokeWidth="4" />
      {/* Cap */}
      <path d="M50 70 Q50 20 100 20 Q150 20 150 70 Z" fill={cap} />
      <path d="M46 70 Q100 54 154 70 Q160 82 148 82 Q100 68 52 82 Q40 82 46 70 Z" fill={cap} />
      <circle cx="100" cy="46" r="13" fill="#ffffff" strokeWidth="3" />
      <text x="100" y="52" textAnchor="middle" fontSize="17" fontWeight="900" fontFamily="Arial, sans-serif" fill={logo} stroke="none">S</text>
    </g>
  )
}

function Spanner() {
  return (
    <g transform="translate(182 172) rotate(12)">
      <rect x="-9" y="-74" width="18" height="120" rx="8" fill="#9ca3af" />
      <path d="M-9 -66 Q-32 -80 -26 -106 Q-22 -118 -10 -122 V-98 L0 -90 L10 -98 V-122 Q22 -118 26 -106 Q32 -80 9 -66 Z" fill="#d1d5db" />
    </g>
  )
}

function Plunger() {
  return (
    <g transform="translate(182 172) rotate(8)">
      <rect x="-6" y="-84" width="12" height="136" rx="5" fill="#f59e0b" />
      <path d="M-30 -84 Q-28 -122 0 -122 Q28 -122 30 -84 Z" fill="#111827" />
    </g>
  )
}

function Keys() {
  return (
    <g transform="translate(182 172)">
      <circle cx="0" cy="-26" r="13" fill="none" stroke="#facc15" strokeWidth="6" />
      <path d="M-6 -38 L-20 -66 M6 -38 L16 -68" stroke={INK} strokeWidth="13" />
      <path d="M-6 -38 L-20 -66 M6 -38 L16 -68" stroke="#e5e7eb" strokeWidth="6" />
    </g>
  )
}

function Clipboard() {
  return (
    <g transform="translate(182 160) rotate(8)">
      <rect x="-34" y="-84" width="68" height="88" rx="6" fill="#b45309" />
      <rect x="-26" y="-74" width="52" height="70" fill="#ffffff" strokeWidth="3" />
      <rect x="-13" y="-92" width="26" height="14" rx="4" fill="#9ca3af" strokeWidth="4" />
      <path d="M-18 -56 H18 M-18 -42 H18 M-18 -28 H6" stroke="#14a3e6" strokeWidth="4" />
    </g>
  )
}

export function PlumbingArtwork(props) {
  return (
    <svg viewBox="0 0 460 480" aria-hidden="true" {...props}>
      <Person x={0} y={24} skin="#8d5524" shade="#6b3e17" hair="#1c1917" shirt="#ffffff" overalls="#1d4ed8" cap="#111827" logo="#CC2525">
        <Spanner />
      </Person>
      <Person x={232} y={24} woman skin="#c68642" shade="#9a6228" hair="#292524" shirt="#fde047" overalls="#374151" cap="#ffffff" logo="#CC2525">
        <Plunger />
      </Person>
    </svg>
  )
}

export function HoldingsArtwork(props) {
  const wheel = x => (
    <g key={x}>
      <circle cx={x} cy="402" r="34" fill="#0b0f14" stroke="#ffffff" strokeWidth="4" />
      <circle cx={x} cy="402" r="13" fill="#cbd5e1" />
    </g>
  )
  return (
    <svg viewBox="0 0 640 480" aria-hidden="true" {...props}>
      <rect x="0" y="436" width="640" height="44" fill="#0b0f14" />
      <path d="M14 460 H626" stroke="#ffffff" strokeWidth="4" strokeDasharray="36 26" />
      {/* Trailer */}
      <rect x="190" y="130" width="440" height="232" rx="8" fill="#ffffff" stroke="#0b0f14" strokeWidth="6" />
      <path d="M193 300 H627 V332 H193 Z" fill="#14a3e6" />
      <g stroke="#cbd5e1" strokeWidth="4">
        {[250, 320, 390, 460, 530, 590].map(x => <path key={x} d={`M${x} 142 V290`} />)}
      </g>
      <rect x="156" y="362" width="474" height="20" fill="#334155" stroke="#0b0f14" strokeWidth="5" />
      {/* Cab */}
      <path d="M14 386 V292 L44 192 Q48 180 62 180 H166 V386 Z" fill="#14a3e6" stroke="#0b0f14" strokeWidth="6" strokeLinejoin="round" />
      <path d="M40 280 L62 204 H114 V280 Z" fill="#e0f2fe" stroke="#0b0f14" strokeWidth="5" strokeLinejoin="round" />
      <path d="M126 204 V368" stroke="#0b0f14" strokeWidth="4" />
      <rect x="100" y="298" width="18" height="7" rx="3" fill="#0b0f14" />
      <rect x="6" y="328" width="22" height="18" rx="4" fill="#fde68a" stroke="#0b0f14" strokeWidth="4" />
      <rect x="4" y="368" width="164" height="20" rx="4" fill="#0b0f14" />
      {[70, 588].map(wheel)}
      <Person x={176} y={10} skin="#e0ac69" shade="#b98242" hair="#57341a" shirt="#ffffff" overalls="#111827" cap="#0b86c2" logo="#0b86c2">
        <Keys />
      </Person>
      <Person x={394} y={10} woman skin="#8d5524" shade="#6b3e17" hair="#1c1917" shirt="#7dd3fc" overalls="#1e293b" cap="#ffffff" logo="#0b86c2">
        <Clipboard />
      </Person>
    </svg>
  )
}

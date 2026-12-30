import { useState } from 'react'
import { loginPictureUrl } from '../loginScreen'
import { PlumbingArtwork, HoldingsArtwork } from './LoginArtwork'

// The picture and colour behind the login card. Used by the login page and by
// the preview in General Settings. Fills its (relative) parent; everything is
// sized from the parent, never the window, so the preview can be scaled down.
//   wide:   colour block behind the card, picture to the right of it
//   banner: a strip above the card (phones and tablets)

// Half the card's width plus breathing room.
const CARD_CLEAR = 226

function Crosses({ color }) {
  return (
    <svg className="absolute" style={{ left: '3%', top: '6%', width: 440, height: 380 }} viewBox="0 0 440 380" aria-hidden="true">
      <g stroke={color} strokeWidth="1.5">
        {[0, 1, 2].flatMap(r => [0, 1, 2].map(c => (
          <path key={`${r}${c}`} d={`M${10 + c * 145} ${60 + r * 125} h100 M${60 + c * 145} ${10 + r * 125} v100`} />
        )))}
      </g>
    </svg>
  )
}

export default function LoginScene({ division, config, variant = 'wide' }) {
  const url = config.mode === 'picture' ? loginPictureUrl(config.image) : null
  const [brokenUrl, setBrokenUrl] = useState(null)
  if (config.mode === 'none') return null

  // No picture chosen yet, or it can't be loaded: the drawn artwork.
  const photo = url && url !== brokenUrl ? url : null
  const cover = photo && config.style === 'cover'
  const holdings = division === 'holdings'
  const Artwork = holdings ? HoldingsArtwork : PlumbingArtwork
  const img = (className, style) => (
    <img src={photo} alt="" onError={() => setBrokenUrl(photo)} className={className} style={style} />
  )

  if (variant === 'banner') {
    return (
      <div className="absolute inset-0 overflow-hidden" style={{ background: config.color }}>
        {cover && img('absolute inset-0 w-full h-full object-cover', { objectPosition: '50% 20%' })}
        {photo && !cover && img('absolute inset-x-0 bottom-0 mx-auto h-[92%] max-w-full object-contain object-bottom')}
        {!photo && (
          // Taller than the strip on purpose: it shows the faces, not the boots.
          <Artwork className="absolute left-1/2 -translate-x-1/2 top-1 h-[250%] max-w-none" />
        )}
      </div>
    )
  }

  return (
    <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
      <div className="absolute inset-y-0" style={{ left: '18%', right: cover ? 0 : '17%', background: config.color }} />
      <Crosses color={holdings ? 'rgba(255,255,255,0.35)' : 'rgba(17,24,39,0.35)'} />
      <div className="absolute inset-y-0 right-0" style={{ left: `calc(50% + ${CARD_CLEAR}px)` }}>
        {cover && img('absolute inset-0 w-full h-full object-cover')}
        {photo && !cover && img('absolute bottom-0 inset-x-0 mx-auto w-full object-contain object-bottom', { height: '88%' })}
        {!photo && (
          <Artwork
            preserveAspectRatio="xMidYMax meet"
            className="absolute bottom-0 inset-x-0 mx-auto w-full"
            style={{ height: '80%' }}
          />
        )}
      </div>
    </div>
  )
}

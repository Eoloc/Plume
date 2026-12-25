// Le ciel des paramètres et la plume qui se remplit (PLU-122). Le ciel est
// autour du panneau, jamais dessus ni derrière un texte à lire : nuages,
// étoiles, lune ou soleil, souffles de vent, comètes (dessins de sky.ts,
// place et mouvement dans styles/settings-sky.css). À gauche, la plume du
// logo se colore avec le défilement ; elle sert aussi de sommaire : un bouton
// par section visible, en travers de la plume.
//
// Fluidité : le défilement n'écrit que des transform et le clip-path de la
// plume, une fois par image, sans rien mesurer (les hauteurs sont relevées
// quand elles changent, ResizeObserver). La couleur rejoint sa place en
// douceur, image par image : une transition CSS, relancée à chaque image du
// défilement, n'avancerait presque pas. Le décor est construit à la première
// ouverture, après la première image du panneau. Paramètres fermés, le ciel et
// la plume ne sont plus affichés (sans .is-live) : aucune animation, aucun
// requestAnimationFrame, aucune minuterie.

import {
  FEATHER_LENGTH,
  FEATHER_TIP,
  fillFraction,
  progressAt,
  scrollTopTo,
  scrollTopToOpen,
  spinePoint,
  type ScrollMetrics
} from './settings-sky-math'
import {
  burstStars,
  createCloud,
  createComet,
  createDown,
  createGust,
  createLogoFeather,
  createMoon,
  createStar,
  createSun,
  durationToken,
  prefersReducedMotion,
  releaseDown,
  setRhythm,
  type LogoFeather
} from './sky'

// Repère de la plume (FEATHER_VIEW_BOX, feather.ts).
const BOX = { x: 136, y: 100, width: 256, height: 308 }

// Bande pâle qui précède la couleur, dans le même repère.
const PALE_AHEAD = 13
// Une fois entière, la couleur dépasse le bout arrondi de la tige.
const END_CAP = 8

// Inclinaison de la plume : degrés pour une vitesse d'un pixel par
// milliseconde, et au plus ; les nuages se penchent un peu moins.
const LEAN_PER_SPEED = 5
const MAX_LEAN = 9
const CLOUD_LEAN = 0.55

// Image la plus longue prise en compte (fenêtre figée un instant), en ms.
const MAX_FRAME = 50
// En deçà, la couleur et l'inclinaison sont posées.
const SETTLED = 0.05

// Sans changement de taille depuis ce temps, la carte est posée (ms).
const RESIZE_SETTLED = 120

// Distance au plus d'un défilement qui glisse, en hauteurs de panneau.
const SMOOTH_PAGES = 2

const STARS = 30
const STRANDS = 3
const FINAL_STRANDS = 10

export interface SettingsSky {
  // La page s'ouvre. section : celle à montrer, null pour rester où elle est.
  open: (section: HTMLElement | null) => void
  // Elle se ferme : les effets en cours s'arrêtent, le ciel part avec elle.
  close: () => void
  // Elle est effacée : plus rien ne tourne.
  stop: () => void
  // Vrai si l'élément cliqué est une bande de la plume, pas le ciel.
  ownsClick: (target: Element) => boolean
}

function block(className: string, ...children: Element[]): HTMLDivElement {
  const element = document.createElement('div')
  element.className = className
  element.append(...children)
  return element
}

function setVariable(element: ElementCSSInlineStyle, name: string, value: number): void {
  element.style.setProperty(name, value.toFixed(3))
}

// Le décor, du plus lointain au plus proche. Étoiles, souffles et comètes sont
// dans les marges, de part et d'autre du panneau, qui les cacherait.
function buildDecor(): { decor: HTMLElement; bank: HTMLElement } {
  const left = block('settings-sky__side settings-sky__side--left')
  const right = block('settings-sky__side settings-sky__side--right')

  // Multiples d'un nombre irrationnel : des places qui ont l'air tirées au
  // hasard, sans paquets ni trous.
  for (let i = 0; i < STARS; i += 1) {
    const star = createStar('is-twinkling settings-sky__star')
    const rank = i + 1
    setVariable(star, '--x', (rank * 0.7549) % 1)
    setVariable(star, '--y', (rank * 0.5698) % 1)
    setVariable(star, '--taille', 0.6 + ((rank * 0.618) % 1) * 0.8)
    setRhythm(star, 0.7 + Math.random() * 0.9, Math.random())
    ;(i % 2 === 0 ? left : right).append(star)
  }

  const orbs = block(
    'settings-sky__orbs',
    createMoon('settings-sky__moon'),
    createSun('settings-sky__sun'),
    // Chacun est posé dans un cadre large comme la marge, qui le fait glisser.
    block('settings-sky__passing is-near', createCloud('is-small')),
    block('settings-sky__passing is-far', createCloud('is-small'))
  )

  const gusts = [
    { side: left, kind: 'plain' },
    { side: left, kind: 'curl' },
    { side: right, kind: 'curl' },
    { side: right, kind: 'plain' },
    { side: right, kind: 'curl' }
  ] as const
  gusts.forEach(({ side, kind }, index) => {
    const gust = createGust(kind, 'is-blowing settings-sky__gust')
    gust.dataset['place'] = String(index + 1)
    // Chacun toutes les 8 à 13 s, à tour de rôle.
    setRhythm(gust, 1 + index * 0.156, (index * 0.37) % 1)
    side.append(gust)
  })

  const comets = [right, left, right].map((side, index) => {
    const comet = block(
      'settings-sky__comet',
      block('settings-sky__comet-path', createComet('settings-sky__comet-body'))
    )
    comet.dataset['place'] = String(index + 1)
    side.append(comet)
    return comet
  })
  comets.forEach((comet, index) => {
    setVariable(comet, '--phase', 0.55 + index * 0.13)
  })

  right.append(block('settings-sky__falling', createDown('settings-sky__falling-down')))

  // Banc de nuages, en bas : une rangée lointaine, une proche. Chaque nuage
  // traverse le ciel de gauche à droite ; régulièrement espacés, ils la
  // couvrent toujours.
  const bank = block('settings-sky__bank')
  for (const { row, count } of [
    { row: 'is-far', count: 3 },
    { row: 'is-near', count: 4 }
  ]) {
    for (let i = 0; i < count; i += 1) {
      const cloud = block(`settings-sky__cloud ${row}`, createCloud())
      setVariable(cloud, '--phase', (i + 0.35) / count)
      setVariable(cloud, '--hauteur', (i * 0.62) % 1)
      bank.append(cloud)
    }
  }

  return { decor: block('settings-sky__decor', left, right, orbs, bank), bank }
}

interface FeatherNav {
  nav: HTMLElement
  lean: HTMLElement
  jump: HTMLElement
  logo: LogoFeather
  tuft: HTMLElement
  bands: HTMLElement
  strands: HTMLElement
  name: HTMLElement
}

// La plume : balancement au repos, inclinaison du défilement et sursaut ont
// chacun leur élément, pour ne pas se disputer le même transform.
function buildFeather(): FeatherNav {
  const logo = createLogoFeather('settings-feather__drawing')
  const tuft = block(
    'settings-feather__tuft',
    block('settings-feather__tuft-float', createDown('is-joy settings-feather__tuft-down'))
  )
  const bands = block('settings-feather__bands')
  const jump = block('settings-feather__jump', logo.svg, tuft, bands)
  const lean = block('settings-feather__lean', jump)
  const strands = block('settings-feather__strands')
  strands.setAttribute('aria-hidden', 'true')
  const name = document.createElement('p')
  name.className = 'settings-feather__name'
  // Déjà dit par le bouton de la section en cours (aria-current).
  name.setAttribute('aria-hidden', 'true')
  const nav = document.createElement('nav')
  nav.className = 'settings-feather'
  nav.setAttribute('aria-label', 'Sections')
  nav.append(block('settings-feather__body', block('settings-feather__sway', lean), strands), name)
  return { nav, lean, jump, logo, tuft, bands, strands, name }
}

// Rapproche une valeur de sa cible, sans dépendre du nombre d'images par
// seconde : après `duration` millisecondes, 98 % du chemin est fait.
function approach(value: number, target: number, elapsed: number, duration: number): number {
  if (duration <= 0 || Math.abs(target - value) < SETTLED) return target
  return target + (value - target) * Math.exp((-4 * elapsed) / duration)
}

export function setupSettingsSky(root: HTMLElement, panel: HTMLElement): SettingsSky {
  const skyElement = root.querySelector<HTMLElement>('.settings-sky')
  if (!skyElement) throw new Error('Ciel des paramètres introuvable')
  const sky = skyElement
  const allSections = [...panel.querySelectorAll<HTMLElement>('.settings__section')]
  // Calque des gerbes d'étoiles des interrupteurs, au-dessus du panneau.
  const sparks = block('settings__sparks')
  sparks.setAttribute('aria-hidden', 'true')

  // Décor, null tant que les paramètres n'ont pas été ouverts.
  let scene: { bank: HTMLElement; feather: FeatherNav } | null = null
  let isLive = false
  let sections: HTMLElement[] = []
  let metrics: ScrollMetrics = { tops: [], clientHeight: 0, maxScroll: 0 }
  // Section en cours, null avant le premier calcul d'une ouverture.
  let current: HTMLElement | null = null
  let isAtEnd = false
  // Rayon de la couleur et inclinaison : affichés, et à atteindre.
  let radius = 0
  let targetRadius = 0
  let lean = 0
  let lastScrollTop = 0
  let lastFrame = 0
  let frame = 0
  let fillDuration = 0
  let leanDuration = 0
  // Section ouverte par une commande : gardée en vue pendant que les listes de
  // la page se remplissent, jusqu'au premier geste.
  let pinned: HTMLElement | null = null

  const titleOf = (section: HTMLElement): string =>
    section.querySelector('.settings__section-title')?.textContent.trim() ?? ''

  // Le décor est dessiné à la taille de la fenêtre, pas de la carte : il ne
  // change pas quand la barre part ou revient (settings-sky.css).
  let skyWidth = 0
  let skyHeight = 0
  const fitSky = (): void => {
    const { outerWidth, outerHeight } = window
    if (outerWidth === skyWidth && outerHeight === skyHeight) return
    skyWidth = outerWidth
    skyHeight = outerHeight
    sky.style.setProperty('--sky-width', `${String(skyWidth)}px`)
    sky.style.setProperty('--sky-height', `${String(skyHeight)}px`)
  }
  // Le temps que la carte change de taille, le décor se fige : redessiner ses
  // nuages à chaque image, en plus de la carte, ferait saccader Ctrl+S.
  let thaw = 0
  window.addEventListener('resize', () => {
    if (!isLive) return
    fitSky()
    sky.classList.add('is-resizing')
    window.clearTimeout(thaw)
    thaw = window.setTimeout(() => {
      sky.classList.remove('is-resizing')
    }, RESIZE_SETTLED)
  })

  const measure = (): void => {
    sections = allSections.filter((section) => !section.hidden)
    metrics = {
      tops: sections.map((section) => section.offsetTop),
      clientHeight: panel.clientHeight,
      maxScroll: panel.scrollHeight - panel.clientHeight
    }
  }

  const paint = (): void => {
    if (!scene) return
    const { logo, tuft } = scene.feather
    scene.feather.lean.style.transform = `rotate(${lean.toFixed(2)}deg)`
    scene.bank.style.transform = `skewX(${(lean * CLOUD_LEAN).toFixed(2)}deg)`
    const center = `at ${String(FEATHER_TIP.x)}px ${String(FEATHER_TIP.y)}px`
    const cut = (r: number): string => `circle(${r.toFixed(1)}px ${center}) view-box`
    logo.full.style.clipPath = cut(radius)
    logo.pale.style.clipPath = cut(radius + PALE_AHEAD)
    // Le calque du duvet a la taille de la plume : ses % sont ceux du dessin.
    const { x, y } = edgeOf(radius)
    tuft.style.transform = `translate(${(x * 100).toFixed(2)}%, ${(y * 100).toFixed(2)}%)`
  }

  // Bord de la couleur sur la nervure, en parts de la largeur et de la hauteur.
  const edgeOf = (edge: number): { x: number; y: number } => {
    const point = spinePoint(Math.min(edge, FEATHER_LENGTH))
    return { x: (point.x - BOX.x) / BOX.width, y: (point.y - BOX.y) / BOX.height }
  }

  // Section en cours : son nom, les repères des titres, et la couleur à atteindre.
  const update = (scrollTop: number): void => {
    if (!scene) return
    const { feather } = scene
    const progress = progressAt(scrollTop, metrics)
    const section = sections[progress.index]
    if (!section) return
    // Premier calcul d'une ouverture : la plume est déjà à sa place, sans effet.
    const isFirst = current === null
    if (section !== current) {
      current = section
      sections.forEach((each, index) => {
        each.classList.toggle('is-passed', index < progress.index)
        each.classList.toggle('is-current', index === progress.index)
      })
      ;[...feather.bands.children].forEach((band, index) => {
        if (index === progress.index) band.setAttribute('aria-current', 'true')
        else band.removeAttribute('aria-current')
      })
      feather.name.textContent = titleOf(section)
      if (!isFirst) {
        feather.name.animate([{ opacity: 0 }, { opacity: 1 }], durationToken('--duree-court'))
        releaseDown(feather.strands, edgeOf(radius), STRANDS)
      }
    }

    // Tout en bas : un sursaut, une fois, jusqu'à ce qu'on remonte.
    const wasAtEnd = isAtEnd
    isAtEnd = metrics.maxScroll > 0 && scrollTop >= metrics.maxScroll - 1
    targetRadius = isAtEnd
      ? FEATHER_LENGTH + END_CAP
      : fillFraction(progress, sections.length) * FEATHER_LENGTH
    if (isAtEnd && !wasAtEnd && !isFirst && !prefersReducedMotion()) {
      feather.jump.animate(
        [
          { transform: 'none' },
          { transform: 'translateY(-4%) scale(1.06) rotate(-3deg)', offset: 0.3 },
          { transform: 'translateY(1%) scale(0.985) rotate(1.5deg)', offset: 0.62 },
          { transform: 'none' }
        ],
        { duration: durationToken('--duree-sursaut'), easing: 'ease-out' }
      )
      releaseDown(feather.strands, { x: 0.5, y: 0.5 }, FINAL_STRANDS, true)
    }
  }

  // Une image du défilement. La boucle continue le temps que la couleur
  // rejoigne sa place et que la plume se redresse, puis s'arrête.
  const step = (now: number): void => {
    const elapsed = Math.min(Math.max(now - lastFrame, 1), MAX_FRAME)
    const { scrollTop } = panel
    const speed = (scrollTop - lastScrollTop) / elapsed
    const targetLean = Math.min(Math.max(speed * LEAN_PER_SPEED, -MAX_LEAN), MAX_LEAN)
    lastFrame = now
    lastScrollTop = scrollTop
    update(scrollTop)
    if (prefersReducedMotion()) {
      radius = targetRadius
      lean = 0
    } else {
      radius = approach(radius, targetRadius, elapsed, fillDuration)
      lean = approach(lean, targetLean, elapsed, leanDuration)
    }
    paint()
    const isSettled = radius === targetRadius && lean === 0 && speed === 0
    frame = isSettled ? 0 : requestAnimationFrame(step)
  }

  const wake = (): void => {
    if (!isLive || !scene || frame !== 0) return
    lastFrame = performance.now()
    frame = requestAnimationFrame(step)
  }

  const indexOf = (section: HTMLElement | null): number =>
    section ? sections.indexOf(section) : -1

  const keepPinned = (): void => {
    const index = indexOf(pinned)
    if (index >= 0) panel.scrollTop = scrollTopToOpen(index, metrics)
    lastScrollTop = panel.scrollTop
  }

  // Une bande par section visible, refaites quand leur liste change (profils
  // masqués en fenêtre privée).
  const renderBands = (): void => {
    if (!scene) return
    const { bands } = scene.feather
    const names = sections.map(titleOf)
    if (names.join('\n') === [...bands.children].map((band) => band.ariaLabel).join('\n')) return
    bands.replaceChildren(
      ...sections.map((section, index) => {
        const band = document.createElement('button')
        band.type = 'button'
        band.className = 'settings-feather__band'
        const name = names[index] ?? ''
        band.ariaLabel = name
        band.title = name
        band.addEventListener('click', () => {
          pinned = null
          // La page glisse jusqu'à une section proche ; plus loin, elle y est
          // d'un coup (le glissement durerait plus d'une seconde) et seule la
          // couleur de la plume fait le chemin.
          const top = scrollTopTo(indexOf(section), metrics)
          const isNear = Math.abs(top - panel.scrollTop) <= SMOOTH_PAGES * metrics.clientHeight
          panel.scrollTo({
            top,
            behavior: isNear && !prefersReducedMotion() ? 'smooth' : 'auto'
          })
          // Tab continue ensuite avec les réglages de la section.
          section.tabIndex = -1
          section.focus({ preventScroll: true })
        })
        return band
      })
    )
    current = null
  }

  const refresh = (): void => {
    if (!isLive) return
    measure()
    renderBands()
    keepPinned()
    // À l'ouverture, la couleur est tout de suite à sa place.
    const isOpening = current === null
    update(panel.scrollTop)
    if (isOpening) {
      radius = targetRadius
      paint()
    } else wake()
  }
  // Observé seulement pendant que la page est ouverte.
  const observer = new ResizeObserver(refresh)

  const build = (): void => {
    const { decor, bank } = buildDecor()
    const feather = buildFeather()
    sky.append(decor)
    root.append(feather.nav, sparks)
    for (const section of allSections) {
      section
        .querySelector('.settings__section-title')
        ?.prepend(createDown('settings__section-mark'))
    }
    scene = { bank, feather }
    feather.nav.classList.add('is-live')
    refresh()
  }

  const release = (): void => {
    pinned = null
  }
  for (const gesture of ['wheel', 'pointerdown', 'keydown'] as const) {
    panel.addEventListener(gesture, release, { passive: true })
  }

  panel.addEventListener('scroll', wake, { passive: true })

  // Un interrupteur qu'on allume lance quelques étoiles. En phase de capture :
  // avant que sa commande ne change son état.
  panel.addEventListener(
    'click',
    (event) => {
      if (!(event.target instanceof Element)) return
      const toggle = event.target.closest('.switch')
      if (!toggle || toggle.getAttribute('aria-checked') === 'true') return
      const { left, top, width, height } = toggle.getBoundingClientRect()
      burstStars(sparks, left + width / 2, top + height / 2)
    },
    { capture: true }
  )

  return {
    open: (section) => {
      isLive = true
      fitSky()
      fillDuration = durationToken('--duree-remplissage')
      leanDuration = durationToken('--duree-long')
      sky.classList.add('is-live')
      scene?.feather.nav.classList.add('is-live')
      pinned = section
      measure()
      keepPinned()
      observer.observe(panel)
      for (const each of allSections) observer.observe(each)
      if (scene) {
        refresh()
        return
      }
      // Première ouverture : le panneau d'abord, le décor à l'image suivante.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (isLive && !scene) build()
        })
      })
    },
    close: () => {
      isLive = false
      observer.disconnect()
      cancelAnimationFrame(frame)
      frame = 0
      sparks.replaceChildren()
      if (!scene) return
      scene.feather.strands.replaceChildren()
      // La sortie du panneau attend la fin des animations en cours
      // (panel-exit.ts) : seules restent les boucles du décor, en CSS.
      for (const element of [sky, scene.feather.nav]) {
        for (const animation of element.getAnimations({ subtree: true })) {
          if (!(animation instanceof CSSAnimation)) animation.cancel()
        }
      }
    },
    stop: () => {
      sky.classList.remove('is-live')
      scene?.feather.nav.classList.remove('is-live')
      current = null
      isAtEnd = false
      lean = 0
    },
    ownsClick: (target) => target.closest('.settings-feather__band') !== null
  }
}

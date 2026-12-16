import { gsap } from 'gsap'
import { beanColor } from '../shared/record.mjs'
import { smooth } from './almanac.js'

const reduced = matchMedia('(prefers-reduced-motion: reduce)')
let reveal
reduced.addEventListener('change', () => {
  if (reduced.matches) reveal?.progress(1)
})

export function enter() {
  reveal?.progress(1)
  if (reduced.matches) return
  reveal = gsap.from(document.querySelector('.log-sheet, .inner'), {
    opacity: 0, duration: .18, ease: 'power2.out', clearProps: 'opacity'
  })
}

export function specimenMotion(element) {
  let bean, halo
  return (target, dt) => {
    if (reduced.matches) dt = 0
    bean = smooth(bean, target, dt, 120)
    halo = smooth(halo, target, dt, 420)
    element.classList.toggle('idle', target == null)
    element.style.setProperty('--bean', bean == null ? '' : beanColor(bean))
    element.style.setProperty('--halo', halo == null ? '' : beanColor(halo))
  }
}

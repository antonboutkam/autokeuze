import { escape } from './view.mjs'

const buttonFor = anchor => anchor.matches('button') ? anchor : anchor.querySelector('.table-photo-button')

export function positionTooltip(tooltip, button) {
  const targetRect = button.getBoundingClientRect()
  if (tooltip.classList.contains('cost-tooltip')) {
    const room = Math.max(targetRect.top, window.innerHeight - targetRect.bottom)
    tooltip.style.maxHeight = Math.max(32, room - 14) + 'px'
  }
  const { width, height } = tooltip.getBoundingClientRect()
  const availableWidth = document.documentElement.clientWidth
  const left = Math.max(8, Math.min(targetRect.left + (targetRect.width - width) / 2, availableWidth - width - 8))
  const fitsBelow = targetRect.bottom + height + 12 <= window.innerHeight
  const top = fitsBelow ? targetRect.bottom + 5 : Math.max(8, targetRect.top - height - 5)
  tooltip.style.left = `${left}px`
  tooltip.style.top = `${top}px`
}

export function setupPhotoTooltips(renderAmount) {
  const selector = renderAmount ? '.table-photo-label, .budget-amount' : '.table-photo-label'
  const anchorFor = element => element?.closest?.(selector)
  const tooltip = document.createElement('figure')
  tooltip.id = 'car-photo-tooltip'
  tooltip.className = 'car-photo-tooltip'
  tooltip.setAttribute('popover', 'manual')
  tooltip.hidden = true
  document.body.append(tooltip)

  let anchor, pinned, timer
  function dismiss() {
    clearTimeout(timer)
    if (!anchor) return
    const button = buttonFor(anchor)
    anchor = null
    pinned = false
    button.setAttribute('aria-expanded', 'false')
    button.removeAttribute('aria-describedby')
    if (typeof tooltip.hidePopover === 'function' && tooltip.matches(':popover-open')) tooltip.hidePopover()
    tooltip.hidden = true
    tooltip.replaceChildren()
  }

  function show(target, pin = false) {
    clearTimeout(timer)
    if (target === anchor) { pinned ||= pin; return }
    dismiss()
    anchor = target
    pinned = pin
    const isAmount = anchor.matches('.budget-amount')
    const photo = isAmount ? anchor.closest('tr').querySelector('.table-photo-label') : anchor
    const { photoCaption, photoHref, photoLinkLabel } = photo?.dataset ?? {}
    tooltip.classList.toggle('cost-tooltip', isAmount)
    tooltip.style.maxHeight = ''
    const button = buttonFor(anchor)
    button.setAttribute('aria-expanded', 'true')
    const image = photo?.querySelector('template')?.innerHTML ?? ''
    if (photoHref && !isAmount) tooltip.removeAttribute('role')
    else {
      tooltip.setAttribute('role', 'tooltip')
      button.setAttribute('aria-describedby', tooltip.id)
    }
    if (isAmount) {
      tooltip.innerHTML = (image ? `<div class="cost-tip-photo">${image}<small>${escape(photoCaption)}</small></div>` : '') + renderAmount(button)
      tooltip.querySelector('img')?.addEventListener('error', event => { event.target.parentElement.hidden = true })
    } else tooltip.innerHTML = `${photoHref ? `<a class="photo-link" href="${escape(photoHref)}" aria-label="${escape(photoLinkLabel)}">${image}</a>` : image}<figcaption>${escape(photoCaption)}</figcaption>`
    const parent = anchor.closest('dialog') ?? document.body
    if (tooltip.parentElement !== parent) parent.append(tooltip)
    tooltip.hidden = false
    if (typeof tooltip.showPopover === 'function') tooltip.showPopover()
    positionTooltip(tooltip, button)
  }

  function scheduleDismiss() {
    clearTimeout(timer)
    if (!pinned) timer = setTimeout(dismiss, 160)
  }

  document.addEventListener('pointerover', event => {
    if (event.pointerType === 'touch') return
    if (tooltip.contains(event.target)) { clearTimeout(timer); return }
    const target = anchorFor(event.target)
    if (target && (!pinned || target === anchor)) show(target)
  })
  document.addEventListener('pointerout', event => {
    if (event.pointerType === 'touch' || !anchor || anchor.contains(document.activeElement) || tooltip.contains(document.activeElement)) return
    const next = event.relatedTarget instanceof Node ? event.relatedTarget : null
    if ((anchor.contains(event.target) || tooltip.contains(event.target))
      && !anchor.contains(next) && !tooltip.contains(next)) scheduleDismiss()
  })
  document.addEventListener('focusin', event => {
    if (tooltip.contains(event.target)) { clearTimeout(timer); return }
    const target = anchorFor(event.target)
    if (target) show(target)
  })
  document.addEventListener('focusout', event => {
    if (event.target === anchor && anchor?.matches('.budget-amount')) { dismiss(); return }
    if (tooltip.contains(event.target) && !tooltip.contains(event.relatedTarget) && !anchor?.contains(event.relatedTarget)) {
      dismiss()
      return
    }
    if (anchor?.contains(event.target) && !anchor.contains(event.relatedTarget)
      && !tooltip.contains(event.relatedTarget)
      && !anchor.matches(':hover') && !tooltip.matches(':hover')) scheduleDismiss()
  })
  document.addEventListener('click', event => {
    const button = event.target.closest('.table-photo-button, .budget-amount')
    if (!button) { if (!tooltip.contains(event.target)) dismiss(); return }
    const target = anchorFor(button)
    if (target === anchor && pinned) dismiss()
    else {
      show(target, true)
      if (event.detail === 0) tooltip.querySelector('a')?.focus({ preventScroll: true })
    }
  })
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !anchor) return
    event.preventDefault()
    event.stopPropagation()
    if (tooltip.contains(document.activeElement)) buttonFor(anchor).focus({ preventScroll: true })
    dismiss()
  }, true)
  document.addEventListener('close', event => { if (event.target.contains(anchor)) dismiss() }, true)
  document.addEventListener('scroll', event => {
    if (!anchor || event.target === tooltip) return
    const button = buttonFor(anchor)
    const rect = button.getBoundingClientRect()
    const scrollArea = button.closest('.table-scroll')?.getBoundingClientRect()
    const inView = rect.bottom > 0 && rect.top < window.innerHeight
      && (!scrollArea || (rect.right > scrollArea.left && rect.left < scrollArea.right && rect.bottom > scrollArea.top && rect.top < scrollArea.bottom))
    if ((anchor.contains(document.activeElement) || tooltip.contains(document.activeElement)) && inView) positionTooltip(tooltip, button)
    else dismiss()
  }, { capture: true, passive: true })
  window.addEventListener('resize', dismiss)
  return dismiss
}

export function bindStudySwipe(root, {canGrade, onGrade}) {
  let gesture = null;

  function reset() {
    const current = gesture;
    gesture = null;
    if (!current) return;
    current.card.style.transform = '';
    current.card.classList.remove('dragging', 'swipe-left', 'swipe-right');
    if (current.card.hasPointerCapture?.(current.pointerId)) {
      current.card.releasePointerCapture(current.pointerId);
    }
  }

  root.addEventListener('pointerdown', event => {
    if (gesture && !event.isPrimary) {
      reset();
      return;
    }
    const card = event.target.closest('article.flash[data-study-card-id]');
    if (!card || gesture || !event.isPrimary ||
      (event.pointerType === 'mouse' && event.button !== 0) ||
      event.target.closest('button, a, input, textarea, select, audio, [contenteditable]') ||
      !canGrade(card.dataset.studyCardId)) return;
    gesture = {
      card,
      cardId: card.dataset.studyCardId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      horizontal: false
    };
  });

  root.addEventListener('pointermove', event => {
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (!gesture.horizontal && Math.abs(dy) > Math.abs(dx) * 1.5) {
      reset();
      return;
    }
    if (!gesture.horizontal && Math.abs(dx) >= 8 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      gesture.horizontal = true;
      gesture.card.setPointerCapture(event.pointerId);
      gesture.card.classList.add('dragging');
    }
    if (!gesture.horizontal) return;
    gesture.card.style.transform = `translateX(${Math.max(-90, Math.min(90, dx))}px)`;
    gesture.card.classList.toggle('swipe-left', dx < 0);
    gesture.card.classList.toggle('swipe-right', dx > 0);
  });

  root.addEventListener('pointerup', event => {
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    const {cardId, startX, startY, horizontal} = gesture;
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    reset();
    if (horizontal && Math.abs(dx) >= 64 && Math.abs(dx) > Math.abs(dy) * 1.5 &&
      canGrade(cardId)) {
      void onGrade(cardId, dx > 0);
    }
  });

  root.addEventListener('pointercancel', reset);
  root.addEventListener('lostpointercapture', reset);
  return {reset};
}

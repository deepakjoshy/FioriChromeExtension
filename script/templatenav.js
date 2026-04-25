/**
 * Tab Navigation Handler
 * Manages active state switching between tab panels
 */

export function initTabNav(options = {}) {
  const onTabActivated =
    typeof options.onTabActivated === 'function' ? options.onTabActivated : () => {};

  const tabButtons = Array.from(document.querySelectorAll('[role="tab"]'));
  const tabPanels = document.querySelectorAll('[role="tabpanel"]');
  if (tabButtons.length === 0) return;

  function activateTab(button, setFocus = false) {
    const targetPanelId = button.getAttribute('aria-controls');
    if (!targetPanelId) return;

    tabButtons.forEach((btn) => {
      const isActive = btn === button;
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      btn.setAttribute('tabindex', isActive ? '0' : '-1');
      btn.classList.toggle('active', isActive);
    });

    tabPanels.forEach((panel) => {
      panel.classList.remove('active');
    });

    const targetPanel = document.getElementById(targetPanelId);
    if (targetPanel) {
      targetPanel.classList.add('active');
      onTabActivated(targetPanelId);
    }

    if (setFocus) button.focus();
  }

  function moveFocusFrom(currentIndex, direction) {
    const max = tabButtons.length - 1;
    let next = currentIndex + direction;
    if (next < 0) next = max;
    if (next > max) next = 0;
    activateTab(tabButtons[next], true);
  }

  tabButtons.forEach((button, index) => {
    button.setAttribute('tabindex', button.classList.contains('active') ? '0' : '-1');

    button.addEventListener('click', (e) => {
      e.preventDefault();
      activateTab(button, false);
    });

    button.addEventListener('keydown', (e) => {
      switch (e.key) {
        case 'ArrowUp':
        case 'ArrowLeft':
          e.preventDefault();
          moveFocusFrom(index, -1);
          break;
        case 'ArrowDown':
        case 'ArrowRight':
          e.preventDefault();
          moveFocusFrom(index, 1);
          break;
        case 'Home':
          e.preventDefault();
          activateTab(tabButtons[0], true);
          break;
        case 'End':
          e.preventDefault();
          activateTab(tabButtons[tabButtons.length - 1], true);
          break;
        case 'Enter':
        case ' ':
          e.preventDefault();
          activateTab(button, true);
          break;
        default:
          break;
      }
    });
  });

  const initiallyActive =
    tabButtons.find((btn) => btn.classList.contains('active')) || tabButtons[0];
  activateTab(initiallyActive, false);
}

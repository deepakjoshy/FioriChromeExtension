/**
 * Tab Navigation Handler
 * Manages active state switching between tab panels
 */

export function initTabNav() {
  const tabButtons = document.querySelectorAll('[role="tab"]');
  const tabPanels = document.querySelectorAll('[role="tabpanel"]');

  tabButtons.forEach((button) => {
    button.addEventListener('click', (e) => {
      e.preventDefault();

      const targetPanelId = button.getAttribute('aria-controls');
      if (!targetPanelId) return;

      tabButtons.forEach((btn) => {
        btn.setAttribute('aria-selected', 'false');
        btn.classList.remove('active');
      });

      tabPanels.forEach((panel) => {
        panel.classList.remove('active');
      });

      button.setAttribute('aria-selected', 'true');
      button.classList.add('active');

      const targetPanel = document.getElementById(targetPanelId);
      if (targetPanel) {
        targetPanel.classList.add('active');
      }
    });
  });
}

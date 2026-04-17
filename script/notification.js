/**
 * Toast Notification System
 * Replaces alert() with a modern, dismissible toast UI.
 *
 * Usage:  Toast.success('Saved!')   Toast.error('Oops', 8000)
 */

function showToast(message, type, duration) {
  // Create container if it doesn't exist
  let container = document.getElementById('notification-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'notification-container';
    container.className = 'notification-container';
    document.body.appendChild(container);
  }

  // Create toast element
  const toast = document.createElement('div');
  toast.className = 'notification notification-' + type;
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');

  // Close button
  const closeBtn = document.createElement('button');
  closeBtn.className = 'notification-close';
  closeBtn.setAttribute('aria-label', 'Close notification');
  closeBtn.innerHTML = '&times;';
  closeBtn.addEventListener('click', () => toast.remove());

  // Content
  const content = document.createElement('div');
  content.className = 'notification-content';
  content.textContent = message;
  toast.appendChild(content);
  toast.appendChild(closeBtn);

  // Add to container
  container.appendChild(toast);

  // Auto-remove after duration
  const timeoutId = setTimeout(() => {
    if (toast.parentElement) {
      toast.remove();
    }
  }, duration);

  // Cancel timeout if manually closed
  closeBtn.addEventListener('click', () => clearTimeout(timeoutId));

  return toast;
}

export const Toast = {
  success: (message, duration) => showToast(message, 'success', duration || 3000),
  error: (message, duration) => showToast(message, 'error', duration || 5000),
  warning: (message, duration) => showToast(message, 'warning', duration || 4000),
  info: (message, duration) => showToast(message, 'info', duration || 3000),
};

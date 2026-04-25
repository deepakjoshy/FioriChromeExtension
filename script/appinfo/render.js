/**
 * render.js — HTML renderers for the Fiori App Info tab.
 * All user-facing strings pass through esc()/safeHref() before insertion.
 */

import { esc, safeHref } from './html-utils.js';

const APP_LIB_BASE = 'https://fioriappslibrary.hana.ondemand.com/sap/fix/externalViewer/';

function formatRoles(rolesString) {
  if (!rolesString) return 'N/A';
  return rolesString
    .replace(/\$/g, '')
    .split(' * ')
    .map((role) => role.trim())
    .filter((role) => role)
    .join(', ');
}

function formatLOB(lobString) {
  if (!lobString) return 'N/A';
  return lobString
    .replace(/\$/g, '')
    .split(',')
    .map((lob) => lob.trim())
    .filter((lob) => lob)
    .join(', ');
}

function appLibLink(appId, releaseId) {
  return safeHref(APP_LIB_BASE + "#/detail/Apps('" + appId + "')/" + releaseId);
}

export function showInlineError(els, message, retryAppId, onRetry) {
  const { appDetailsContent, appDetailsSection } = els;
  const retryBtn = retryAppId
    ? ' <button class="btn btn-ghost btn-sm inline-error-retry" data-appid="' +
      esc(retryAppId) +
      '"><i class="fa-solid fa-rotate-right"></i> Retry</button>'
    : '';

  appDetailsContent.innerHTML =
    '<div class="inline-error" role="alert">' +
    '<i class="fa-solid fa-circle-exclamation"></i> ' +
    '<span>' +
    esc(message) +
    '</span>' +
    retryBtn +
    '</div>';
  appDetailsSection.classList.remove('hidden');

  const retry = appDetailsContent.querySelector('.inline-error-retry');
  if (retry && onRetry) {
    retry.addEventListener('click', onRetry);
  }
}

export function showPartialWarning(els, failedSections) {
  const { appDetailsContent } = els;
  const warningEl = document.createElement('div');
  warningEl.className = 'inline-warning';
  warningEl.setAttribute('role', 'status');
  warningEl.innerHTML =
    '<i class="fa-solid fa-triangle-exclamation"></i> ' +
    '<span>Some sections could not be loaded: ' +
    esc(failedSections.join(', ')) +
    '. Other data is shown below.</span>';
  appDetailsContent.insertBefore(warningEl, appDetailsContent.firstChild);
}

export function populateVersionDropdown(versionSelect, btnGetDetails, versions) {
  versionSelect.innerHTML = '';

  if (versions.length === 0) {
    versionSelect.innerHTML = '<option value="">No versions found</option>';
    versionSelect.disabled = true;
    return;
  }

  const defaultOption = document.createElement('option');
  defaultOption.value = '';
  defaultOption.textContent = 'Select a version';
  versionSelect.appendChild(defaultOption);

  versions.forEach((version) => {
    const option = document.createElement('option');
    option.value = version.id;
    option.textContent = version.displayName || version.name;
    versionSelect.appendChild(option);
  });

  const latestVersion = versions[0];
  if (latestVersion && latestVersion.id) {
    versionSelect.value = latestVersion.id;
    btnGetDetails.style.display = 'inline-block';
  }

  versionSelect.disabled = false;
}

function renderTable(title, items, columnClass, cells) {
  if (!items || items.length === 0) return '';
  const headerCells = cells.map((c) => `<div class="data-cell">${esc(c.header)}</div>`).join('');
  const rows = items
    .map((item) => {
      const rowCells = cells.map((c) => c.render(item)).join('');
      return `<div class="data-row">${rowCells}</div>`;
    })
    .join('');

  return `
    <div class="details-section">
      <h4>${esc(title)} (${items.length})</h4>
      <div class="data-table ${columnClass}">
        <div class="data-header">${headerCells}</div>
        ${rows}
      </div>
    </div>
  `;
}

function renderIcfNodes(icfNodes, webDynproICFNodes) {
  const allICFNodes = [
    ...icfNodes
      .filter((node) => node.BSPApplicationURL)
      .map((node) => ({ ...node, nodeType: 'SICF' })),
    ...webDynproICFNodes
      .filter((node) => node.BSPApplicationURL)
      .map((node) => ({ ...node, nodeType: 'WebDynpro' })),
  ];

  return renderTable('SAPUI5 Application', allICFNodes, 'data-table--cols-icf', [
    {
      header: 'Technical Name',
      render: (n) => `<div class="data-cell" title="${esc(n.BSPName)}">${esc(n.BSPName)}</div>`,
    },
    {
      header: 'Path to ICF Node',
      render: (n) => {
        const href = safeHref(n.BSPApplicationURL);
        const content = href
          ? `<a href="${href}" target="_blank" rel="noopener noreferrer" title="${esc(n.BSPApplicationURL)}">${esc(n.BSPApplicationURL)}</a>`
          : `<span title="${esc(n.BSPApplicationURL)}">${esc(n.BSPApplicationURL)}</span>`;
        return `<div class="data-cell data-cell--mono">${n.BSPApplicationURL ? content : '-'}</div>`;
      },
    },
    {
      header: 'SAP UI5 Component',
      render: (n) =>
        `<div class="data-cell" title="${esc(n.SAPUI5ComponentId)}">${esc(n.SAPUI5ComponentId) || '-'}</div>`,
    },
  ]);
}

export function displayDetailedAppInfo(els, args) {
  const { appDetailsContent, appDetailsSection } = els;
  const {
    jsonData,
    basicDetails,
    appId,
    releaseId,
    externalReleaseName,
    odataData,
    icfData,
    webDynproData,
    technicalCatalogData,
    businessCatalogData,
    businessGroupData,
    pageData,
    spaceData,
    additionalIntentsData,
  } = args;

  try {
    const detailsResult = jsonData.d?.results?.[0] || jsonData.d || {};
    const odataServices = odataData?.d?.results || [];
    const icfNodes = icfData?.d?.results || [];
    const webDynproICFNodes = webDynproData?.d?.results || [];
    const technicalCatalogs = technicalCatalogData?.d?.results || [];
    const businessCatalogs = businessCatalogData?.d?.results || [];
    const businessGroups = businessGroupData?.d?.results || [];
    const pages = pageData?.d?.results || [];
    const spaces = spaceData?.d?.results || [];
    const additionalIntents = additionalIntentsData?.d?.results || [];

    const icfHtml = renderIcfNodes(icfNodes, webDynproICFNodes);

    const odataHtml = renderTable('OData Services', odataServices, 'data-table--cols-2', [
      {
        header: 'Service Name',
        render: (s) =>
          `<div class="data-cell" title="${esc(s.appName || s.TechnicalName)}">${esc(s.TechnicalName)}</div>`,
      },
      {
        header: 'PFCG Role',
        render: (s) => `<div class="data-cell">${esc(s.PFCGRole)}</div>`,
      },
    ]);

    const technicalCatalogHtml = renderTable(
      'Technical Catalogs',
      technicalCatalogs,
      'data-table--cols-1',
      [
        {
          header: 'Technical Catalog',
          render: (c) =>
            `<div class="data-cell data-cell--ellipsis" title="${esc(c.TechincalCatalog)}">${esc(c.TechincalCatalog)}</div>`,
        },
      ]
    );

    const businessCatalogHtml = renderTable(
      'Business Catalogs',
      businessCatalogs,
      'data-table--cols-1',
      [
        {
          header: 'Business Catalog',
          render: (c) =>
            `<div class="data-cell data-cell--ellipsis" title="${esc(c.BusinessCatalogName)}">${esc(c.BusinessCatalogName)}</div>`,
        },
      ]
    );

    const businessGroupHtml = renderTable('Business Groups', businessGroups, 'data-table--cols-2', [
      {
        header: 'Business Group',
        render: (g) =>
          `<div class="data-cell" title="${esc(g.BusinessGroupName)}">${esc(g.BusinessGroupName)}</div>`,
      },
      {
        header: 'Description',
        render: (g) => `<div class="data-cell">${esc(g.BusinessGroupDescription) || 'N/A'}</div>`,
      },
    ]);

    const pageHtml = renderTable('Pages', pages, 'data-table--cols-2', [
      {
        header: 'Page Name',
        render: (p) => `<div class="data-cell" title="${esc(p.PageName)}">${esc(p.PageName)}</div>`,
      },
      {
        header: 'Description',
        render: (p) => `<div class="data-cell">${esc(p.PageDescription) || 'N/A'}</div>`,
      },
    ]);

    const spaceHtml = renderTable('Spaces', spaces, 'data-table--cols-2', [
      {
        header: 'Space Name',
        render: (s) =>
          `<div class="data-cell" title="${esc(s.SpaceName)}">${esc(s.SpaceName)}</div>`,
      },
      {
        header: 'Space Title',
        render: (s) => `<div class="data-cell">${esc(s.SpaceTitle) || 'N/A'}</div>`,
      },
    ]);

    const targetMappingHtml = renderTable(
      'Target Mappings',
      additionalIntents,
      'data-table--cols-target',
      [
        {
          header: 'Semantic Object',
          render: (i) =>
            `<div class="data-cell" title="${esc(i.SemanticObject)}">${esc(i.SemanticObject)}</div>`,
        },
        {
          header: 'Semantic Action',
          render: (i) =>
            `<div class="data-cell" title="${esc(i.SemanticAction)}">${esc(i.SemanticAction)}</div>`,
        },
        {
          header: 'Parameters',
          render: (i) =>
            `<div class="data-cell" title="${esc(i.MappingSignatureKeyVal)}">${esc(i.MappingSignatureKeyVal)}</div>`,
        },
      ]
    );

    const appLibHref = appLibLink(appId, releaseId);

    const extendedInfoHtml = detailsResult.Title
      ? `
        <div class="details-section">
          <h4>Extended Information</h4>
          <div class="app-details-grid">
            ${detailsResult.Title ? `<div class="detail-item full-width"><strong>Title:</strong> ${esc(detailsResult.Title)}</div>` : ''}
            ${detailsResult.Description ? `<div class="detail-item full-width"><strong>Description:</strong> ${esc(detailsResult.Description)}</div>` : ''}
            ${safeHref(detailsResult.URL) ? `<div class="detail-item full-width"><strong>Documentation URL:</strong> <a href="${safeHref(detailsResult.URL)}" target="_blank" rel="noopener noreferrer">${esc(detailsResult.URL)}</a></div>` : ''}
          </div>
        </div>
      `
      : '';

    const appName = basicDetails.appName || basicDetails.applicationComponentText || appId;
    const firstIntent = additionalIntents[0];
    const bookmarkHash = firstIntent
      ? '#' + firstIntent.SemanticObject + '-' + firstIntent.SemanticAction
      : '';
    const bookmarkDesc =
      appId +
      (basicDetails.applicationComponentText ? ' - ' + basicDetails.applicationComponentText : '');

    appDetailsContent.innerHTML = `
      <div class="details-header">
        <h3><a href="${appLibHref}" target="_blank" rel="noopener noreferrer" class="app-name-link">${esc(appName)}</a></h3>
        ${
          bookmarkHash
            ? `<div class="details-header-actions">
          <div class="appinfo-open-wrap">
            <button class="btn btn-ghost btn-sm btn-open-in-system" data-hash="${esc(bookmarkHash)}">
              <i class="fa-solid fa-arrow-up-right-from-square"></i> Open in System
            </button>
          </div>
          <button class="btn btn-ghost btn-sm btn-bookmark-app" data-appname="${esc(appName)}" data-apphash="${esc(bookmarkHash)}" data-description="${esc(bookmarkDesc)}"><i class="fa-solid fa-bookmark"></i> Add to Bookmarks</button>
        </div>`
            : ''
        }
      </div>

      <div class="details-section">
        <h4>Basic Information</h4>
        <div class="app-details-grid">
          <div class="detail-item"><strong>App ID:</strong> ${esc(appId)}</div>
          <div class="detail-item"><strong>Release Version:</strong> ${esc(externalReleaseName || releaseId)}</div>
          <div class="detail-item"><strong>Application Component:</strong> ${esc(basicDetails.applicationComponentText) || 'N/A'}</div>
          <div class="detail-item"><strong>Application Type:</strong> ${esc(basicDetails.applicationType || detailsResult.ApplicationType) || 'N/A'}</div>
          <div class="detail-item"><strong>UI Technology:</strong> ${esc(basicDetails.uiTechnology || detailsResult.UITechnology) || 'N/A'}</div>
          <div class="detail-item"><strong>Product Category:</strong> ${esc(formatRoles(basicDetails.productCategoryDetails)) || 'N/A'}</div>
        </div>
      </div>

      <div class="details-section">
        <h4>Business Context</h4>
        <div class="app-details-grid">
          <div class="detail-item full-width"><strong>Business Roles:</strong> ${esc(formatRoles(basicDetails.roleNameCombined))}</div>
          <div class="detail-item full-width"><strong>Line of Business:</strong> ${esc(formatLOB(basicDetails.lobCombined))}</div>
        </div>
      </div>

      ${odataHtml}
      ${icfHtml}
      ${technicalCatalogHtml}
      ${businessCatalogHtml}
      ${businessGroupHtml}
      ${spaceHtml}
      ${pageHtml}
      ${targetMappingHtml}
      ${extendedInfoHtml}
    `;

    appDetailsSection.classList.remove('hidden');
    appDetailsSection.scrollIntoView({ behavior: 'smooth' });
    return true;
  } catch {
    return false;
  }
}

export function displayBasicAppDetails(els, details, releaseId, appId, externalReleaseName) {
  const { appDetailsContent, appDetailsSection } = els;
  const appLibHref = appLibLink(appId, releaseId);
  const appName = details.appName || details.applicationComponentText || 'App Details';

  appDetailsContent.innerHTML = `
    <div class="details-header">
      <h3><a href="${appLibHref}" target="_blank" rel="noopener noreferrer" class="app-name-link">${esc(appName)}</a></h3>
    </div>

    <div class="details-section">
      <h4>Information</h4>
      <div class="app-details-grid">
        <div class="detail-item"><strong>App ID:</strong> ${esc(details.appId) || 'N/A'}</div>
        <div class="detail-item"><strong>Selected Version:</strong> ${esc(externalReleaseName || releaseId)}</div>
        <div class="detail-item"><strong>Application Component:</strong> ${esc(details.applicationComponentText) || 'N/A'}</div>
        <div class="detail-item"><strong>Application Type:</strong> ${esc(details.applicationType) || 'N/A'}</div>
        <div class="detail-item"><strong>UI Technology:</strong> ${esc(details.uiTechnology) || 'N/A'}</div>
        <div class="detail-item"><strong>Product Category:</strong> ${esc(formatRoles(details.productCategoryDetails)) || 'N/A'}</div>
        <div class="detail-item full-width"><strong>Business Roles:</strong> ${esc(formatRoles(details.roleNameCombined))}</div>
        <div class="detail-item full-width"><strong>Line of Business:</strong> ${esc(formatLOB(details.lobCombined))}</div>
      </div>
    </div>
  `;

  appDetailsSection.classList.remove('hidden');
  appDetailsSection.scrollIntoView({ behavior: 'smooth' });
}

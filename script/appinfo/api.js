/**
 * api.js — Fiori Apps Library OData client.
 * Pure fetch/parse layer; no DOM references.
 */

import { Logger } from '../logger.js';
import { API_BASE } from '../constants.js';
import { encParam } from './html-utils.js';

/**
 * Fetch a URL with an AbortSignal.
 * Rejects with a descriptive error on HTTP failure.
 */
export async function fetchWithSignal(url, signal) {
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error('HTTP ' + r.status + ' from ' + url);
  return r.json();
}

/**
 * Build a Details-level API URL with encoded parameters.
 */
export function detailsUrl(appId, releaseId, lang, nav, query) {
  const a = encParam(appId);
  const r = encParam(releaseId);
  const l = encParam(lang);
  let url =
    API_BASE +
    '/Details(' +
    "inpfioriId='" +
    a +
    "'," +
    "inpreleaseId='" +
    r +
    "'," +
    "inpLanguage='" +
    l +
    "'," +
    "fioriId='" +
    a +
    "'," +
    "releaseId='" +
    r +
    "')";
  if (nav) url += '/' + nav;
  url += '?$format=json';
  if (query) url += '&' + query;
  return url;
}

/**
 * Parse the InputFilterParam response and extract version and app detail
 * information.
 * @throws {Error} when the response has no results.
 */
export function parseApiResponse(jsonData) {
  const results = jsonData.d?.results || [];
  if (results.length === 0) {
    throw new Error('No app data found');
  }

  const appResult = results[0];
  const appData = {
    appId: appResult.appId || '',
    releaseId: appResult.releaseId || '',
    appName: appResult.AppName || appResult.applicationComponentText || '',
    applicationComponentText: appResult.ApplicationComponentText || '',
    roleNameCombined: appResult.RoleNameCombined || '',
    lobCombined: appResult.LobCombined || '',
    backendSoftwareComponentVersions: appResult.BackendSoftwareComponentVersions || '',
    pvFrontend: appResult.PVFrontend || '',
    pvBackend: appResult.PVBackend || '',
    productCategoryDetails: appResult.ProductCategoryDetails || '',
    applicationType: appResult.ApplicationType || '',
    uiTechnology: appResult.UITechnology || '',
    otherReleases: {},
  };

  if (appResult.otherReleases) {
    try {
      appData.otherReleases = JSON.parse(appResult.otherReleases);
    } catch (e) {
      Logger.warn('Failed to parse otherReleases JSON', e);
    }
  }

  const versions = [];
  if (appData.releaseId) {
    versions.push({
      id: appData.releaseId,
      name: `${appData.releaseId} (Current)`,
      isCurrent: true,
    });
  }
  Object.keys(appData.otherReleases).forEach((releaseId) => {
    if (releaseId !== appData.releaseId) {
      versions.push({ id: releaseId, name: releaseId, isCurrent: false });
    }
  });

  versions.sort((a, b) => {
    if (a.isCurrent) return -1;
    if (b.isCurrent) return 1;
    return a.id.localeCompare(b.id);
  });

  return { versions, details: appData };
}

/**
 * Enrich versions array with ExternalReleaseName from the All_Rel endpoint.
 * Returns versions matched by the all-releases lookup (so display labels are
 * stable); falls back to the raw list on any non-abort failure.
 */
export async function enrichVersionsWithExternalNames(appId, versions, signal) {
  const firstVersionId = versions[0]?.id;
  if (!firstVersionId) return versions;

  const allRelUrl = detailsUrl(
    appId,
    firstVersionId,
    'None',
    'All_Rel',
    '$top=100&$orderby=releaseRank%20desc'
  );

  try {
    const data = await fetchWithSignal(allRelUrl, signal);
    const allReleases = data.d?.results || [];

    const releaseMap = {};
    allReleases.forEach((release) => {
      if (release.allReleases && release.ExternalReleaseName) {
        releaseMap[release.allReleases] = release.ExternalReleaseName;
      }
    });

    return versions
      .map((version) => {
        const externalName = releaseMap[version.id];
        if (externalName) {
          return {
            ...version,
            displayName: version.isCurrent ? externalName + ' (Current)' : externalName,
          };
        }
        return null;
      })
      .filter((version) => version !== null);
  } catch (error) {
    if (error.name !== 'AbortError') {
      Logger.warn('Version enrichment failed, using raw version IDs', error);
    }
    return versions;
  }
}

/**
 * Search the InputFilterParam endpoint for an appId and parse the response.
 */
export async function searchAppVersions(appId, signal) {
  const apiUrl =
    API_BASE + "/InputFilterParam(InpFilterValue='" + encParam(appId) + "')/Results?$format=json";
  const jsonData = await fetchWithSignal(apiUrl, signal);
  return parseApiResponse(jsonData);
}

/**
 * Search the InputFilterParam endpoint by app name/description.
 * Returns an array of unique apps: [{ appId, appName, componentText }]
 */
export async function searchAppsByName(query, signal) {
  const apiUrl =
    API_BASE + "/InputFilterParam(InpFilterValue='" + encParam(query) + "')/Results?$format=json";
  const jsonData = await fetchWithSignal(apiUrl, signal);
  const results = jsonData.d?.results || [];

  // Deduplicate by appId — API may return same app for different releases
  const seen = new Map();
  for (const r of results) {
    const appId = String(r.appId || '').toUpperCase();
    if (!appId || !/^F\d{4}[A-Z]*$/.test(appId) || seen.has(appId)) continue;
    seen.set(appId, {
      appId,
      appName: r.AppName || r.applicationComponentText || '',
      componentText: r.ApplicationComponentText || '',
    });
  }
  return [...seen.values()];
}

/**
 * Try to resolve a Fiori App ID from a list of candidate strings (titles,
 * component names, etc.) by calling InputFilterParam for each.
 * Returns null when no unique/strong match is found.
 */
export async function lookupAppIdFromCandidates(candidates) {
  const directMatch = candidates.find((candidate) => /^F\d{4}$/i.test(candidate));
  if (directMatch) {
    return { appId: directMatch.toUpperCase(), matchedBy: directMatch, confidence: 'direct' };
  }

  const appIdVotes = new Map();

  for (const candidate of candidates) {
    const apiUrl =
      API_BASE +
      "/InputFilterParam(InpFilterValue='" +
      encParam(candidate) +
      "')/Results?$format=json";

    try {
      const response = await fetch(apiUrl);
      if (!response.ok) continue;
      const jsonData = await response.json();
      const ids = [
        ...new Set(
          (jsonData.d?.results || [])
            .map((result) => String(result.appId || '').toUpperCase())
            .filter((appId) => /^F\d{4}$/.test(appId))
        ),
      ];

      if (ids.length === 1) {
        const existing = appIdVotes.get(ids[0]) || { count: 0, matchedBy: candidate };
        appIdVotes.set(ids[0], {
          count: existing.count + 1,
          matchedBy: existing.matchedBy || candidate,
        });
      }
    } catch (error) {
      Logger.warn('Candidate lookup failed', { candidate, error: error.message });
    }
  }

  if (appIdVotes.size === 1) {
    const [appId, vote] = [...appIdVotes.entries()][0];
    return { appId, matchedBy: vote.matchedBy, confidence: vote.count > 1 ? 'strong' : 'search' };
  }

  const rankedVotes = [...appIdVotes.entries()].sort((a, b) => b[1].count - a[1].count);
  if (rankedVotes[0] && rankedVotes[0][1].count > 1) {
    return {
      appId: rankedVotes[0][0],
      matchedBy: rankedVotes[0][1].matchedBy,
      confidence: 'strong',
    };
  }

  return null;
}

/**
 * Fetch all detail sub-sections in parallel and return
 * { values, failedSections, allAborted } for the caller to render.
 */
export async function fetchAppDetailSections(appId, releaseId, signal) {
  const paged = '$skip=0&$top=100';
  const descriptors = [
    { name: 'Details', url: detailsUrl(appId, releaseId, 'en') },
    { name: 'OData Services', url: detailsUrl(appId, releaseId, 'en', 'ODataServices') },
    { name: 'ICF Nodes', url: detailsUrl(appId, releaseId, 'en', 'ICFNodes') },
    { name: 'WebDynpro ICF', url: detailsUrl(appId, releaseId, 'en', 'WebDynproICFNodes') },
    {
      name: 'Technical Catalogs',
      url: detailsUrl(appId, releaseId, 'None', 'SplitTechnicalCatalog', paged),
    },
    {
      name: 'Business Catalogs',
      url: detailsUrl(appId, releaseId, 'None', 'SplitBusinessCatalog', paged),
    },
    {
      name: 'Business Groups',
      url: detailsUrl(appId, releaseId, 'None', 'SplitBusinessGroup', paged),
    },
    { name: 'Pages', url: detailsUrl(appId, releaseId, 'None', 'SplitPage', paged) },
    { name: 'Spaces', url: detailsUrl(appId, releaseId, 'None', 'SplitSpace', paged) },
    {
      name: 'Target Mappings',
      url: detailsUrl(appId, releaseId, 'None', 'SplitAdditionalIntents', paged),
    },
  ];

  const results = await Promise.allSettled(
    descriptors.map((desc) => fetchWithSignal(desc.url, signal))
  );

  const allAborted = results.every(
    (r) => r.status === 'rejected' && r.reason && r.reason.name === 'AbortError'
  );

  const values = results.map((r) => (r.status === 'fulfilled' ? r.value : null));

  const failedSections = [];
  results.forEach((r, i) => {
    if (r.status === 'rejected' && i > 0) {
      failedSections.push(descriptors[i].name);
      Logger.warn('Section fetch failed: ' + descriptors[i].name, r.reason);
    }
  });

  return { values, failedSections, allAborted, primaryReason: results[0].reason };
}

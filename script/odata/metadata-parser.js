/**
 * metadata-parser.js — Parse OData $metadata (EDMX) into a navigable graph.
 *
 * Output shape:
 *   {
 *     entitySets: [{ name, type }],            // type is fully-qualified (NS.Type)
 *     types: {
 *       'NS.Type': {
 *         keys:     ['Field1', ...],
 *         properties: [{ name, type, nullable }],
 *         navProps:   [{ name, target, cardinality }] // target = 'NS.Type', cardinality = '1' | 'N'
 *       }
 *     }
 *   }
 *
 * Supports OData V2 (Association/AssociationSet) and V4 (inline Type="Collection(NS.X)" / "NS.X").
 * V3 uses the V2 form. Returns an empty graph on parse error or missing EntityContainer.
 */

const EMPTY = { entitySets: [], types: {} };

export function parseMetadata(xmlText) {
  if (!xmlText || typeof xmlText !== 'string') return clone(EMPTY);

  let doc;
  try {
    doc = new DOMParser().parseFromString(xmlText, 'text/xml');
  } catch {
    return clone(EMPTY);
  }
  if (!doc || doc.querySelector('parsererror')) return clone(EMPTY);

  const schemas = Array.from(doc.getElementsByTagName('Schema'));
  if (schemas.length === 0) return clone(EMPTY);

  const types = {}; // 'NS.Type' → { keys, properties, navProps }
  const associations = {}; // 'NS.Assoc' → { ends: [{ role, type, multiplicity }] }
  const entitySets = []; // [{ name, type, ns }]
  // V2 nav-prop targets are resolved via Association+ToRole. Capture (typeFqn, navName) → { relationship, toRole }.
  const v2NavRefs = [];

  schemas.forEach((schema) => {
    const ns = schema.getAttribute('Namespace') || '';

    // Associations (V2/V3)
    childrenByTag(schema, 'Association').forEach((assoc) => {
      const name = assoc.getAttribute('Name');
      if (!name) return;
      const ends = childrenByTag(assoc, 'End').map((e) => ({
        role: e.getAttribute('Role') || '',
        type: e.getAttribute('Type') || '',
        multiplicity: e.getAttribute('Multiplicity') || '',
      }));
      associations[ns + '.' + name] = { ends };
    });

    // Entity types
    childrenByTag(schema, 'EntityType').forEach((et) => {
      const name = et.getAttribute('Name');
      if (!name) return;
      const fqn = ns + '.' + name;

      const keyEl = childrenByTag(et, 'Key')[0];
      const keys = keyEl
        ? childrenByTag(keyEl, 'PropertyRef')
            .map((p) => p.getAttribute('Name'))
            .filter(Boolean)
        : [];

      const properties = childrenByTag(et, 'Property')
        .map((p) => ({
          name: p.getAttribute('Name') || '',
          type: p.getAttribute('Type') || '',
          nullable: p.getAttribute('Nullable') !== 'false',
        }))
        .filter((p) => p.name);

      const navProps = [];
      childrenByTag(et, 'NavigationProperty').forEach((np) => {
        const navName = np.getAttribute('Name');
        if (!navName) return;
        const v4Type = np.getAttribute('Type');
        if (v4Type) {
          // V4 form: Type="NS.X" or "Collection(NS.X)"
          const { target, cardinality } = parseV4NavType(v4Type);
          navProps.push({ name: navName, target, cardinality });
        } else {
          // V2 form: Relationship + ToRole — resolve later once all associations are loaded
          v2NavRefs.push({
            ownerType: fqn,
            navName,
            relationship: np.getAttribute('Relationship') || '',
            toRole: np.getAttribute('ToRole') || '',
          });
          navProps.push({ name: navName, target: '', cardinality: '' }); // placeholder
        }
      });

      types[fqn] = { keys, properties, navProps };
    });

    // Entity sets (under EntityContainer)
    childrenByTag(schema, 'EntityContainer').forEach((container) => {
      childrenByTag(container, 'EntitySet').forEach((es) => {
        const name = es.getAttribute('Name');
        const entityType = es.getAttribute('EntityType');
        if (name && entityType) {
          entitySets.push({ name, type: entityType });
        }
      });
    });
  });

  // Resolve V2 nav-prop targets via the captured associations
  v2NavRefs.forEach((ref) => {
    const assoc = associations[ref.relationship];
    if (!assoc) return;
    const toEnd = assoc.ends.find((e) => e.role === ref.toRole);
    if (!toEnd) return;
    const ownerNav = types[ref.ownerType]?.navProps.find((n) => n.name === ref.navName);
    if (!ownerNav) return;
    ownerNav.target = toEnd.type;
    ownerNav.cardinality = multiplicityToCardinality(toEnd.multiplicity);
  });

  // Drop nav-props we couldn't resolve (kept the navigator render simple)
  Object.values(types).forEach((t) => {
    t.navProps = t.navProps.filter((n) => n.target);
  });

  return { entitySets, types };
}

// ── Helpers ───────────────────────────────────────────

function parseV4NavType(raw) {
  const m = raw.match(/^Collection\(([^)]+)\)$/);
  if (m) return { target: m[1], cardinality: 'N' };
  return { target: raw, cardinality: '1' };
}

function multiplicityToCardinality(mult) {
  // OData V2 Multiplicity values: '0..1', '1', '*'
  if (mult === '*') return 'N';
  return '1'; // both '1' and '0..1' navigate to a single entity
}

function childrenByTag(parent, tag) {
  const out = [];
  const kids = parent.children || [];
  for (let i = 0; i < kids.length; i++) {
    if (kids[i].localName === tag || kids[i].tagName === tag) out.push(kids[i]);
  }
  return out;
}

function clone(o) {
  return JSON.parse(JSON.stringify(o));
}

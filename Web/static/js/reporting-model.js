
export const EXPECTED_KINDS = ['physical', 'vm'];
export const EXPECTED_DEVICES = ['', 'server', 'storage', 'desktop', 'laptop', 'kiosk'];

export const expected = (n) => Boolean(n && EXPECTED_KINDS.includes(n.kind)
  && EXPECTED_DEVICES.includes(n.device || '') && !n.planned && !n.unmanaged);

export const expectedPlaces = (nodes) => (Array.isArray(nodes) ? nodes : []).filter((n) => n && n.id && expected(n));

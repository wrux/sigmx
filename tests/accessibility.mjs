import { expect } from '@playwright/test';

// Chromium exposes computed roles and live-region properties through CDP.
export async function accessibleNodes(page) {
  const session = await page.context().newCDPSession(page);
  try {
    const { nodes } = await session.send('Accessibility.getFullAXTree');
    return nodes.filter((node) => !node.ignored);
  } finally {
    await session.detach();
  }
}

export function expectAnnouncement(nodes, role, priority, message) {
  const regions = nodes.filter(
    (node) =>
      node.role.value === role &&
      nodes.some((child) => node.childIds.includes(child.nodeId) && child.name.value === message),
  );
  expect(regions).toHaveLength(1);
  expect(regions[0].properties).toContainEqual(
    expect.objectContaining({ name: 'live', value: expect.objectContaining({ value: priority }) }),
  );
}

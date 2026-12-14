import {
  getContainerRuntimeClient,
  type StartedTestContainer,
} from 'testcontainers';

// Removes only the containers this run started, by id.
export default async function globalTeardown(): Promise<void> {
  const containers = ((globalThis as Record<string, unknown>)
    .__IT_CONTAINERS__ ?? []) as StartedTestContainer[];
  const client = await getContainerRuntimeClient();

  // One at a time, stop then remove: on rootless Podman a combined stop+remove can fail
  // while the network namespace is still being torn down, so removal is retried.
  for (const container of containers) {
    try {
      await container.stop({ remove: false });
    } catch (error) {
      console.warn(`Failed to stop container ${container.getId()}:`, error);
    }
    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        await client.container.remove(
          client.container.getById(container.getId()),
          { removeVolumes: true },
        );
        break;
      } catch (error) {
        if (attempt === 5)
          console.warn(
            `Failed to remove container ${container.getId()}:`,
            error,
          );
        else await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  }
}

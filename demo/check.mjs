// Runs inside the backend image, against the web entry point, so it covers nginx too.
//   node demo/check.mjs <web url>          is the app served and the API reachable?
//   node demo/check.mjs <web url> --seed   also creates demo accounts and sends a live message
// --seed uses a public password: only for throwaway stacks, never a real deployment.
import { randomUUID } from 'node:crypto';
import { io } from 'socket.io-client';

const baseUrl = process.argv[2];
const seed = process.argv.includes('--seed');
const PASSWORD = 'demo-password';

async function call(method, path, { token, body } = {}) {
  const response = await fetch(`${baseUrl}/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body && JSON.stringify(body),
  });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    data = text.slice(0, 200);
  }
  return { status: response.status, data };
}

function expectStatus(step, { status, data }, ...allowed) {
  if (!allowed.includes(status)) {
    throw new Error(`${step}: HTTP ${status} ${JSON.stringify(data)}`);
  }
  return data;
}

async function signIn(username) {
  const email = `${username}@example.com`;
  const registered = await call('POST', '/auth/register', {
    body: { username, email, password: PASSWORD },
  });
  if (registered.status === 201) return registered.data;
  expectStatus(`register ${email}`, registered, 409);
  return expectStatus(
    `login ${email}`,
    await call('POST', '/auth/login', { body: { email, password: PASSWORD } }),
    201,
  );
}

async function joinRoom(token, roomId) {
  const socket = io(`${baseUrl}/chat`, {
    transports: ['websocket'],
    auth: { token },
    reconnection: false,
  });
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  const ack = await socket.timeout(10_000).emitWithAck('joinRoom', roomId);
  if (!ack.ok) throw new Error(`joinRoom: ${ack.error}`);
  return socket;
}

async function checkReachable() {
  const page = await fetch(baseUrl);
  if (!page.ok || !(await page.text()).includes('id="root"')) {
    throw new Error(`web page: HTTP ${page.status}`);
  }
  expectStatus('API without a token', await call('GET', '/auth/me'), 401);
  console.log('ok  web page and API respond');
}

async function checkLiveChat() {
  const alice = await signIn('alice');
  const bob = await signIn('bob');
  console.log('ok  demo accounts');

  const request = await call('POST', '/friends/request', {
    token: alice.accessToken,
    body: { recipientId: bob.user.id },
  });
  // 409: already requested or friends from an earlier run.
  expectStatus('friend request', request, 201, 409);
  if (request.status === 201) {
    expectStatus(
      'accept friend request',
      await call('PATCH', `/friends/request/${request.data.id}`, {
        token: bob.accessToken,
        body: { status: 'ACCEPTED' },
      }),
      200,
    );
  }

  const room = expectStatus(
    'open direct message',
    await call('POST', '/chat-rooms/dm', {
      token: alice.accessToken,
      body: { targetUserId: bob.user.id },
    }),
    201,
  );
  const sender = await joinRoom(alice.accessToken, room.id);
  const recipient = await joinRoom(bob.accessToken, room.id);
  try {
    const clientMessageId = randomUUID();
    const delivered = new Promise((resolve, reject) => {
      setTimeout(
        () => reject(new Error('message was not delivered live in 30s')),
        30_000,
      ).unref();
      recipient.on('newMessage', (message) => {
        if (message.clientMessageId === clientMessageId) resolve(message);
      });
    });
    const ack = await sender.timeout(10_000).emitWithAck('sendMessage', {
      roomId: room.id,
      content: 'Hello Bob, this message was sent by the demo check.',
      clientMessageId,
    });
    if (!ack.ok) throw new Error(`sendMessage: ${ack.error}`);
    await delivered;
    console.log('ok  message saved and delivered live');

    const history = expectStatus(
      'history',
      await call('GET', `/messages?roomId=${room.id}`, {
        token: bob.accessToken,
      }),
      200,
    );
    if (!history.data.some((message) => message.id === ack.message.id)) {
      throw new Error('message is missing from history');
    }
    console.log('ok  message in history');
  } finally {
    sender.disconnect();
    recipient.disconnect();
  }
  console.log(`\nDemo logins: alice@example.com, bob@example.com (password: ${PASSWORD})`);
}

try {
  await checkReachable();
  if (seed) await checkLiveChat();
  process.exit(0);
} catch (error) {
  console.error(`FAILED  ${error.message}`);
  process.exit(1);
}

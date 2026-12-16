import { axiosForBackend } from '@client/src/platform/http';

export interface LocalSession {
  loggedIn: boolean;
  userId?: string;
  userName?: string;
}

const SESSION_TIMEOUT_MS = 8_000;

/**
 * 读取自部署会话（`GET /api/auth/me`）。
 *
 * 返回 `null` 表示「拿不到结论」——托管形态没有这个端点、重启窗口内服务还没起来，
 * 都属于这一档。调用方必须自己决定兜底方向：登录页拿不到结论就放行到控制台
 * （不能把用户锁在一个不存在的登录页上），向导拿不到结论就当作未登录。
 */
export async function getLocalSession(): Promise<LocalSession | null> {
  try {
    const response = await axiosForBackend.get<LocalSession>('/api/auth/me', {
      timeout: SESSION_TIMEOUT_MS,
    });
    const data: LocalSession | null = response?.data ?? null;
    if (data === null || typeof data.loggedIn !== 'boolean') return null;
    return data;
  } catch {
    return null;
  }
}

/** 登录成功后返回 true；失败抛出（文案由调用方取服务端 message） */
export async function loginWithPassword(input: {
  username: string;
  password: string;
}): Promise<void> {
  await axiosForBackend.post(
    '/api/auth/login',
    { username: input.username, password: input.password },
    { timeout: SESSION_TIMEOUT_MS },
  );
}

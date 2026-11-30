import prisma from '../lib/prisma.js';

/**
 * Crea un job que recorre a los usuarios con notificaciones activadas (tabla UserPushToken)
 * y ejecuta processUser(userId, context) para cada uno.
 *
 * - Si una ejecución anterior sigue corriendo, la nueva no hace nada.
 * - Un error con un usuario se registra y se sigue con el siguiente.
 * - context.now: hora de inicio (segundos); context.cache: Map compartido durante la ejecución,
 *   útil para no consultar a Moodle lo mismo por cada usuario (p. ej. los foros de un curso).
 */
export function createUserJob(label, processUser) {
  let isRunning = false;

  return async function run() {
    if (isRunning) return;
    isRunning = true;

    try {
      const users = await prisma.userPushToken.findMany({ select: { userId: true } });
      const context = { now: Math.floor(Date.now() / 1000), cache: new Map() };

      for (const { userId } of users) {
        try {
          await processUser(userId, context);
        } catch (error) {
          console.error(`[${label}] Error con usuario ${userId}:`, error.message);
        }
      }
    } catch (error) {
      console.error(`[${label}] Error general:`, error.message);
    } finally {
      isRunning = false;
    }
  };
}

/** Devuelve cache[key]; si no existe, lo calcula con load() y lo guarda. */
export async function cached(cache, key, load) {
  if (!cache.has(key)) cache.set(key, await load());
  return cache.get(key);
}

export function formatTimeLeft(seconds) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.round(minutes / 60)} h`;
}

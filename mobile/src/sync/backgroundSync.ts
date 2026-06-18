import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { syncNow } from './syncService';

const TASK_NAME = 'historial-background-sync';

TaskManager.defineTask(TASK_NAME, async () => {
  const wardId = process.env.EXPO_PUBLIC_WARD_ID;
  if (!wardId) return BackgroundTask.BackgroundTaskResult.Failed;
  try {
    await syncNow(wardId);
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export async function registerBackgroundSync() {
  const registered = await TaskManager.isTaskRegisteredAsync(TASK_NAME);
  if (!registered) await BackgroundTask.registerTaskAsync(TASK_NAME, { minimumInterval: 15 });
}

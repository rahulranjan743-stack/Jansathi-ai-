import {
  Unsubscribe,
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { OperationType, auth, db, handleFirestoreError } from '../firebase';
import type { ChatMessage } from '../types';
import {
  CHAT_FIRESTORE_LIMITS,
  SortableChatMessage,
  createChatMessageId,
  deleteUserChatHistoryPaged,
  isValidFirestoreChatDocId,
  mapFirestoreDocToChatMessage,
  prepareChatMessageForFirestore,
  sortAndLimitChatMessages,
} from './chatHistoryHelpers';

export {
  CHAT_FIRESTORE_LIMITS,
  createChatMessageId,
  deleteUserChatHistoryPaged,
  isValidFirestoreChatDocId,
  mapFirestoreDocToChatMessage,
  prepareChatMessageForFirestore,
  sortAndLimitChatMessages,
};
export type { FirestoreChatMessagePayload, SortableChatMessage } from './chatHistoryHelpers';

export function subscribeToUserChatHistory(
  uid: string,
  onMessages: (messages: ChatMessage[]) => void,
  onError: (friendlyMessage: string) => void,
): Unsubscribe {
  const cleanUid = uid.trim();
  const chatPath = `users/${cleanUid}/chatMessages`;
  if (!cleanUid || !isValidFirestoreChatDocId(cleanUid)) {
    onError('Invalid user account identifier.');
    return () => {};
  }

  const q = query(
    collection(db, 'users', cleanUid, 'chatMessages'),
    orderBy('createdAt', 'desc'),
    limit(CHAT_FIRESTORE_LIMITS.maxMessagesFetch),
  );

  return onSnapshot(
    q,
    (snap) => {
      const mapped: SortableChatMessage[] = [];
      for (const docSnap of snap.docs) {
        const parsed = mapFirestoreDocToChatMessage(
          docSnap.id,
          docSnap.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>,
        );
        if (parsed) mapped.push(parsed);
      }
      onMessages(sortAndLimitChatMessages(mapped, CHAT_FIRESTORE_LIMITS.maxMessagesFetch));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, chatPath);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to load saved chat history.';
        onError(
          msg.toLowerCase().includes('permission')
            ? 'Verify your email or phone to sync chat history across devices.'
            : 'Unable to load saved chat history from cloud right now.',
        );
      }
    },
  );
}

export async function saveChatMessageToFirestore(
  uid: string,
  message: ChatMessage,
  clientOrder: number,
): Promise<void> {
  const cleanUid = uid.trim();
  if (!cleanUid || !isValidFirestoreChatDocId(cleanUid) || auth.currentUser?.uid !== cleanUid) {
    handleFirestoreError(
      new Error('Permission denied: authenticated user does not match chat message owner.'),
      OperationType.CREATE,
      `users/${cleanUid}/chatMessages`,
    );
  }

  const { payload } = prepareChatMessageForFirestore(
    message,
    cleanUid,
    clientOrder,
    serverTimestamp(),
  );
  const path = `users/${cleanUid}/chatMessages/${payload.id}`;
  try {
    await setDoc(doc(db, 'users', cleanUid, 'chatMessages', payload.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function clearUserChatHistoryInFirestore(uid: string): Promise<number> {
  const cleanUid = uid.trim();
  const chatPath = `users/${cleanUid}/chatMessages`;
  try {
    const colRef = collection(db, 'users', cleanUid, 'chatMessages');
    const { deletedCount } = await deleteUserChatHistoryPaged({
      targetUid: cleanUid,
      authenticatedUid: auth.currentUser?.uid,
      pageSize: CHAT_FIRESTORE_LIMITS.deleteBatchSize,
      fetchPage: async (limitCount) => {
        const snap = await getDocs(query(colRef, limit(limitCount)));
        return snap.docs.map((docSnap) => {
          const data = docSnap.data() as { ownerId?: unknown };
          return {
            id: docSnap.id,
            ref: docSnap.ref,
            parentUserId: docSnap.ref.parent.parent?.id ?? null,
            ownerId: data.ownerId,
          };
        });
      },
      commitBatchDelete: async (refs) => {
        const batch = writeBatch(db);
        for (const ref of refs) {
          batch.delete(ref);
        }
        await batch.commit();
      },
    });
    return deletedCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, chatPath);
  }
}

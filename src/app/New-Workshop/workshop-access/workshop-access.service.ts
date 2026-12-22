import { Injectable, inject } from '@angular/core';
import { Firestore, doc, getDoc, setDoc, serverTimestamp } from '@angular/fire/firestore';
import { Auth } from '@angular/fire/auth';
import { AuthguardService } from '../../authguard.service';
import {
  EMPTY_ADMIN_LISTS,
  NO_ACCESS,
  WorkshopAccess,
  WorkshopAccessGrants,
  WorkshopAdminLists,
  canSeeCommunication,
  normaliseGrants,
  readAdminLists,
  readGrants,
} from './workshop-access.model';
import { readDirectoryLight } from './participant-directory-light';

/** One choosable person, as shown in the access pickers. */
export interface WorkshopPerson { id: string; name: string; email: string; }

/** The one shared document that holds the three global lists. */
const ADMIN_COLLECTION = 'static meta data';
const ADMIN_DOC = 'Workshop Admin';
/** One document per workshop, carrying the same id as the workshop itself. */
const SETTINGS_COLLECTION = 'workshopsettings';
/**
 * The picker list, kept in the app's own IndexedDB cache (10-minute life, the
 * same store the profile map uses). Without it every visit re-read the whole
 * participant collection — the other pickers on this screen never did, because
 * they read the profile map, which has always been cached.
 */
const DIRECTORY_CACHE_KEY = 'cache_workshopAccessDirectory';

/**
 * Reads and writes who may do what on the workshop screens.
 *
 * The global lists are read once per session and shared by every screen that
 * asks — the workshops list, the editor, the new-users screen and each
 * dashboard all need the same answer, and none of them should pay for a
 * separate read. `refreshAdminLists()` re-reads after the editor saves.
 */
@Injectable({ providedIn: 'root' })
export class WorkshopAccessService {
  private firestore = inject(Firestore);
  private guard = inject(AuthguardService);
  private auth = inject(Auth);

  private adminListsPromise: Promise<WorkshopAdminLists> | null = null;
  private profileIdPromise: Promise<string | null> | null = null;
  /** The uid `profileIdPromise` was read for: another sign-in in the same tab reads again. */
  private profileIdUid: string | null = null;
  private directoryPromise: Promise<WorkshopPerson[]> | null = null;

  /**
   * Everyone who can be given access, read from the participant directory only —
   * new users are deliberately not offered here. Read once per session: it is a
   * whole-collection read and every picker asks the same question.
   */
  getParticipantDirectory(): Promise<WorkshopPerson[]> {
    if (!this.directoryPromise) {
      this.directoryPromise = (async () => {
        try {
          const cached = await this.guard.getCache(DIRECTORY_CACHE_KEY);
          if (Array.isArray(cached) && cached.length) return cached as WorkshopPerson[];
        } catch (err) {
          console.warn('Participant directory cache unavailable:', err);
        }
        try {
          const people: WorkshopPerson[] = (await this.readDirectoryRows())
            .filter(p => p.name || p.email)
            .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
          // Store only what a picker needs — three short strings per person —
          // rather than the whole participant document.
          this.guard.setCache(DIRECTORY_CACHE_KEY, people).catch(() => { });
          return people;
        } catch (err) {
          console.error('Could not read the participant directory:', err);
          // Not kept: the next picker (or the Enroll dialog opened again) reads again (2026-12-01).
          this.directoryPromise = null;
          return [];
        }
      })();
    }
    return this.directoryPromise;
  }

  /**
   * Every participant metadata doc as {id, name, email}. The light read first (name and email only — see
   * participant-directory-light.ts, 2026-12-01); should it fail for any reason, the whole-document SDK read as before,
   * so a picker never loses people because of the light path.
   */
  private async readDirectoryRows(): Promise<WorkshopPerson[]> {
    try {
      const token = await this.auth.currentUser?.getIdToken();
      if (token) return await readDirectoryLight(this.firestore.app, token);
    } catch (err) {
      console.warn('Light participant directory read failed; reading whole documents instead:', err);
    }
    const res: any = await this.guard.getParticipantMetaMap();
    const docdata = res?.docdata || {};
    return Object.keys(docdata).map(id => ({
      id,
      name: (docdata[id]?.name ?? '').toString().trim(),
      email: (docdata[id]?.email ?? '').toString().trim(),
    }));
  }

  /**
   * The signed-in person's profileid, or null when it cannot be resolved. Kept per uid: logout does not reload
   * the page, so a different admin signing in to the same tab must not inherit the last one's id (it decides
   * screen access, and screens write it as "who did this").
   */
  currentProfileId(): Promise<string | null> {
    const uid = this.auth.currentUser?.uid || this.guard.uid || null;
    if (!this.profileIdPromise || this.profileIdUid !== uid) {
      this.profileIdUid = uid;
      this.profileIdPromise = (async () => {
        try {
          const roles: any = await this.guard.getRoles(uid || undefined);
          return roles?.['profile_ref']?.id || null;
        } catch (err) {
          console.error('Could not resolve the signed-in profile:', err);
          return null;
        }
      })();
    }
    return this.profileIdPromise;
  }

  getAdminLists(): Promise<WorkshopAdminLists> {
    if (!this.adminListsPromise) {
      this.adminListsPromise = (async () => {
        try {
          const snap = await getDoc(doc(this.firestore, ADMIN_COLLECTION, ADMIN_DOC));
          return readAdminLists(snap.exists() ? snap.data() : null);
        } catch (err) {
          // One retry: a single failed read would otherwise close every screen,
          // because nobody has access unless a list says so.
          console.error('Could not read the workshop admin lists, retrying:', err);
          try {
            const snap = await getDoc(doc(this.firestore, ADMIN_COLLECTION, ADMIN_DOC));
            return readAdminLists(snap.exists() ? snap.data() : null);
          } catch (retryErr) {
            console.error('Could not read the workshop admin lists:', retryErr);
            this.adminListsPromise = null;   // so the next screen tries again
            return { ...EMPTY_ADMIN_LISTS };
          }
        }
      })();
    }
    return this.adminListsPromise;
  }

  /**
   * "Communication" in the app bar's gear menu. Read every time and not kept with the lists above: the app bar asks at every
   * sign-in, and the workshop screens should not then work with lists read long before they were opened.
   */
  async seesCommunication(profileId: string | null | undefined): Promise<boolean> {
    if (!profileId) return false;
    const snap = await getDoc(doc(this.firestore, ADMIN_COLLECTION, ADMIN_DOC));
    return canSeeCommunication(profileId, snap.exists() ? snap.data() : null);
  }

  refreshAdminLists(): Promise<WorkshopAdminLists> {
    this.adminListsPromise = null;
    return this.getAdminLists();
  }

  async saveAdminLists(lists: WorkshopAdminLists): Promise<void> {
    await setDoc(
      doc(this.firestore, ADMIN_COLLECTION, ADMIN_DOC),
      {
        workshopdashboardadmin: lists.dashboardAdmins || [],
        workshopeditaccess: lists.editAccess || [],
        workshopnewusersaccess: lists.newUsersAccess || [],
      },
      { merge: true },
    );
    // clearworkshop is not written here (no editor manages it), so the merge leaves it as stored.
    this.adminListsPromise = Promise.resolve({
      dashboardAdmins: [...(lists.dashboardAdmins || [])],
      editAccess: [...(lists.editAccess || [])],
      newUsersAccess: [...(lists.newUsersAccess || [])],
      clearWorkshop: [...(lists.clearWorkshop || [])],
    });
  }

  async getWorkshopGrants(workshopId: string): Promise<WorkshopAccessGrants> {
    if (!workshopId) return {};
    try {
      const snap = await getDoc(doc(this.firestore, SETTINGS_COLLECTION, workshopId));
      return readGrants(snap.exists() ? snap.data() : null);
    } catch (err) {
      console.error('Could not read the dashboard access for this workshop:', err);
      return {};
    }
  }

  /**
   * The workshop's access document carries the workshop's own id so the
   * collection can be read on its own without joining back to the workshop.
   */
  async saveWorkshopGrants(workshopId: string, grants: WorkshopAccessGrants, savedBy?: string | null): Promise<void> {
    if (!workshopId) return;
    // mergeFields, not merge: `dashboardaccess` is replaced whole. A plain merge deep-merged the map, so
    // a person removed (or set to None) kept their stored actions — Clear included — whenever anyone
    // else still had a row (2026-11-12). Other fields on the document are still left as they are.
    await setDoc(
      doc(this.firestore, SETTINGS_COLLECTION, workshopId),
      {
        workshopid: workshopId,
        dashboardaccess: normaliseGrants(grants),
        updatedat: serverTimestamp(),
        ...(savedBy ? { updatedby: savedBy } : {}),
      },
      { mergeFields: ['workshopid', 'dashboardaccess', 'updatedat', ...(savedBy ? ['updatedby'] : [])] },
    );
  }

  /** Everything one dashboard needs: who I am, what I was granted, who the admins are. */
  async accessFor(workshopId: string): Promise<WorkshopAccess> {
    try {
      const [profileId, lists, grants] = await Promise.all([
        this.currentProfileId(),
        this.getAdminLists(),
        this.getWorkshopGrants(workshopId),
      ]);
      return new WorkshopAccess(profileId, grants, lists.dashboardAdmins, lists.clearWorkshop);
    } catch (err) {
      console.error('Could not resolve dashboard access:', err);
      return NO_ACCESS;
    }
  }
}

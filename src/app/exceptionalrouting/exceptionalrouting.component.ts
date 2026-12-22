import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-exceptionalrouting',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './exceptionalrouting.component.html',
  styleUrls: ['./exceptionalrouting.component.css']
})
export class ExceptionalroutingComponent implements OnInit {

  constructor(private router: Router) {}

  messageTitle = '';
  messageSubtitle = '';
  deeplinkPath: string = '';
  mode: 'app' | 'invalid' = 'invalid';

  readonly androidStoreUrl =
    'https://play.google.com/store/apps/details?id=com.soe.launchyourlegacy';
  readonly iosStoreUrl = 'https://apps.apple.com/in/app/breakthroughs/id1450187620';
  readonly androidQrSrc = ExceptionalroutingComponent.qrSrc(this.androidStoreUrl);
  readonly iosQrSrc = ExceptionalroutingComponent.qrSrc(this.iosStoreUrl);

  /**
   * The visitor's device platform (phones and tablets). Android/iOS devices get only
   * their store's button instead of QR codes; 'other' gets QR codes, or both buttons
   * on a narrow screen.
   */
  platform: 'android' | 'ios' | 'other' = ExceptionalroutingComponent.detectPlatform();

  private static qrSrc(data: string): string {
    return `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(data)}`;
  }

  private static detectPlatform(): 'android' | 'ios' | 'other' {
    const ua = navigator.userAgent || '';
    if (/android/i.test(ua)) return 'android';
    // iPadOS 13+ reports itself as a Mac, so also check for touch support.
    if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) {
      return 'ios';
    }
    return 'other';
  }

  mobileRoutes: string[] = [
    '/generalcontent/',
    '/eiflix/',
    '/tv-auth',
    '/home',
    '/content/',
    '/calendar',
    '/recommended/',
    '/workshop/'
  ];

  ngOnInit(): void {
    const path = window.location.pathname;

    console.log('Incoming URL:', path);

    if (this.isMobileDeepLink(path)) {
      this.mode = 'app';
      this.deeplinkPath = path;
      return;
    }

    this.mode = 'invalid';
    this.messageTitle = 'Invalid URL';
    this.messageSubtitle = 'Redirecting to homepage...';

    setTimeout(() => {
      this.router.navigateByUrl('/EISDashboard', { replaceUrl: true });
    }, 1500);
  }

  isMobileDeepLink(path: string): boolean {
    return this.mobileRoutes.some(route => path.startsWith(route));
  }

  openApp(): void {
    const appUrl = `breakthroughs://${this.deeplinkPath}`;
    window.location.href = appUrl;
  }

  goToAndroid(): void {
    window.location.href = this.androidStoreUrl;
  }

  goToIOS(): void {
    window.location.href = this.iosStoreUrl;
  }
}

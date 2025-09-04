import { HttpEvent, HttpHandler, HttpInterceptor, HttpRequest, HttpResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { Observable, Observer, of } from 'rxjs';

/**
 * answers requests to mock-data with file-content in universal mode
 * and handles special cases for Lighthouse testing
 */
@Injectable()
export class UniversalMockInterceptor implements HttpInterceptor {
  intercept(req: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    if (!SSR) {
      console.warn('UniversalMockInterceptor is active for non-server platform');
    }

    const url = req.url && typeof req.url === 'string' ? req.url : '';
    const isMockAsset =
      url.startsWith('/assets/mock-data') || url.startsWith('assets/mock-data') || url.startsWith('./assets/mock-data');

    const isLighthouseTest = process.env.DISABLE_MOCK_DATA === 'true';

    if (isLighthouseTest && (url?.includes('blubber') || req.url?.includes('blubber'))) {
      return of(new HttpResponse<unknown>({ body: {} }));
    }

    if (!isMockAsset) {
      return next.handle(req);
    }

    // eslint-disable-next-line no-console
    console.log(`loading mock-data for '${req.url}' from file system.`);
    return new Observable((observer: Observer<HttpResponse<unknown>>) => {
      let rootPath = process.cwd();
      if (rootPath && rootPath.indexOf('browser') > 0) {
        rootPath = process.cwd().split('browser')[0];
      }

      const relPath = url.replace(/^\//, '');
      const file = join(rootPath, 'browser', relPath);
      if (!existsSync(file)) {
        if (isLighthouseTest) {
          observer.next(new HttpResponse<unknown>({ body: {} }));
          observer.complete();
        } else {
          const errString = `mock data file '${file}' not found!`;
          console.error(errString);
          observer.error(errString);
        }
      } else {
        const content = JSON.parse(readFileSync(file, 'utf8'));
        observer.next(new HttpResponse<unknown>({ body: content }));
        observer.complete();
      }
    });
  }
}

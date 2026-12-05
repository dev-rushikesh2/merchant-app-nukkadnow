import { Pipe, PipeTransform, inject } from '@angular/core';
import { LanguageService } from './language.service';

@Pipe({
  name: 't',
  standalone: true,
  pure: false,
})
export class TranslatePipe implements PipeTransform {
  private readonly langService = inject(LanguageService);

  transform(value: string | null | undefined): string {
    if (!value) return '';
    return this.langService.translate(value);
  }
}

import { BaseHelp } from '@laravel/baton/oclif'

/** nib's help, under the product's name rather than the binary's. */
export default class CloudHelp extends BaseHelp {
  protected override title(): string {
    return 'Laravel Cloud CLI'
  }
}

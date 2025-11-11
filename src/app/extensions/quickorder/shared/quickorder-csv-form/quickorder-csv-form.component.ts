import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, OnInit, ViewChild } from '@angular/core';
import { FormBuilder, FormGroup } from '@angular/forms';

import { ShoppingFacade } from 'ish-core/facades/shopping.facade';
import { SkuQuantityType } from 'ish-core/models/product/product.model';
import { CsvImportData, CsvImportHandler, CsvImportStatus } from 'ish-core/utils/csv/csv.import-handler';

@Component({
  selector: 'ish-quickorder-csv-form',
  templateUrl: './quickorder-csv-form.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class QuickorderCsvFormComponent implements OnInit {
  @ViewChild('fileInput') fileInput: ElementRef<HTMLInputElement>;

  private productsFromCsv: SkuQuantityType[] = [];
  csvForm: FormGroup;
  status: CsvImportStatus = 'Default';

  quickOrderHeaders: string[] = ['Product ID', 'Quantity'];

  constructor(private shoppingFacade: ShoppingFacade, private cdRef: ChangeDetectorRef, private fb: FormBuilder) {}

  ngOnInit(): void {
    this.productsFromCsv = [];
    this.csvForm = this.fb.group({
      csvFile: [undefined],
    });
  }

  parseCsvData(csvData: CsvImportData) {
    try {
      this.productsFromCsv = csvData.data
        .map(line => line.split(','))
        .map(columns => ({
          sku: columns[0].trim(),
          quantity: +columns[1].trim(),
        }))
        .filter(record => record.sku && !isNaN(record.quantity));
      this.status = 'Valid';
    } catch (error) {
      this.status = 'InvalidData';
      this.productsFromCsv = [];
    }
  }

  onFileChange(event: Event) {
    const input = event.target as HTMLInputElement;
    CsvImportHandler.processCsvFile(input.files[0], this.quickOrderHeaders)
      .then(fileContent => {
        this.parseCsvData(fileContent);
        this.cdRef.markForCheck();
      })
      .catch(error => {
        this.status = error;
        this.cdRef.markForCheck();
      });
  }

  addCsvToCart() {
    if (this.productsFromCsv.length > 0) {
      this.productsFromCsv.forEach(product => {
        this.shoppingFacade.addProductToBasket(product.sku, product.quantity);
      });
    }
    this.resetInput();
  }

  resetInput() {
    this.productsFromCsv = [];
    this.status = 'Default';
    this.csvForm.reset();

    if (this.fileInput) {
      this.fileInput.nativeElement.value = '';
    }
  }

  get isCsvDisabled() {
    return this.status !== 'Valid' && this.status !== 'Default';
  }

  get parsedProducts(): SkuQuantityType[] {
    return this.productsFromCsv;
  }
}

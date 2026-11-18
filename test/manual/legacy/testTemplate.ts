const Excel: any = require('../../../dist/exceljs.nodejs');

const workbook = new Excel.Workbook();
workbook.xlsx
  .readFile('./out/template.xlsx')
  .then(stream => {
    const options: any = {
      useSharedStrings: true,
      useStyles: true,
    };

    return stream.xlsx
      .writeFile('./out/template-out.xlsx', options)
      .then(() => {
        console.log('Done.');
      });
  })
  .catch(error => {
    console.error(error.message);
    console.error(error.stack);
  });

export {};

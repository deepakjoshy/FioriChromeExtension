/**
 * @jest-environment jsdom
 */
import { parseMetadata } from '../odata/metadata-parser.js';

const V2_FIXTURE = `<?xml version="1.0" encoding="utf-8"?>
<edmx:Edmx xmlns:edmx="http://schemas.microsoft.com/ado/2007/06/edmx" Version="1.0">
  <edmx:DataServices>
    <Schema xmlns="http://schemas.microsoft.com/ado/2008/09/edm" Namespace="SO_SRV">
      <EntityType Name="SalesOrder">
        <Key><PropertyRef Name="SalesOrderID"/></Key>
        <Property Name="SalesOrderID" Type="Edm.String" Nullable="false"/>
        <Property Name="CustomerName" Type="Edm.String"/>
        <NavigationProperty Name="to_Items" Relationship="SO_SRV.SO_to_Items" ToRole="ItemRole" FromRole="OrderRole"/>
        <NavigationProperty Name="to_Customer" Relationship="SO_SRV.SO_to_Cust" ToRole="CustRole" FromRole="OrderRole"/>
      </EntityType>

      <EntityType Name="Item">
        <Key><PropertyRef Name="ItemID"/></Key>
        <Property Name="ItemID" Type="Edm.String" Nullable="false"/>
        <Property Name="Quantity" Type="Edm.Decimal"/>
      </EntityType>

      <EntityType Name="Customer">
        <Key><PropertyRef Name="CustomerID"/></Key>
        <Property Name="CustomerID" Type="Edm.String" Nullable="false"/>
        <Property Name="Name" Type="Edm.String"/>
      </EntityType>

      <Association Name="SO_to_Items">
        <End Role="OrderRole" Type="SO_SRV.SalesOrder" Multiplicity="1"/>
        <End Role="ItemRole"  Type="SO_SRV.Item"       Multiplicity="*"/>
      </Association>

      <Association Name="SO_to_Cust">
        <End Role="OrderRole" Type="SO_SRV.SalesOrder" Multiplicity="1"/>
        <End Role="CustRole"  Type="SO_SRV.Customer"   Multiplicity="0..1"/>
      </Association>

      <EntityContainer Name="SO_SRV_Entities" m:IsDefaultEntityContainer="true"
                       xmlns:m="http://schemas.microsoft.com/ado/2007/08/dataservices/metadata">
        <EntitySet Name="SalesOrderSet" EntityType="SO_SRV.SalesOrder"/>
        <EntitySet Name="ItemSet"       EntityType="SO_SRV.Item"/>
        <EntitySet Name="CustomerSet"   EntityType="SO_SRV.Customer"/>
      </EntityContainer>
    </Schema>
  </edmx:DataServices>
</edmx:Edmx>`;

const V4_FIXTURE = `<?xml version="1.0" encoding="utf-8"?>
<edmx:Edmx xmlns:edmx="http://docs.oasis-open.org/odata/ns/edmx" Version="4.0">
  <edmx:DataServices>
    <Schema xmlns="http://docs.oasis-open.org/odata/ns/edm" Namespace="Catalog">
      <EntityType Name="Product">
        <Key><PropertyRef Name="ID"/></Key>
        <Property Name="ID" Type="Edm.Int32" Nullable="false"/>
        <Property Name="Name" Type="Edm.String"/>
        <NavigationProperty Name="Category" Type="Catalog.Category"/>
        <NavigationProperty Name="Reviews"  Type="Collection(Catalog.Review)"/>
      </EntityType>
      <EntityType Name="Category">
        <Key><PropertyRef Name="ID"/></Key>
        <Property Name="ID" Type="Edm.Int32" Nullable="false"/>
        <Property Name="Title" Type="Edm.String"/>
      </EntityType>
      <EntityType Name="Review">
        <Key><PropertyRef Name="ID"/></Key>
        <Property Name="ID" Type="Edm.Int32" Nullable="false"/>
      </EntityType>
      <EntityContainer Name="Container">
        <EntitySet Name="Products"   EntityType="Catalog.Product"/>
        <EntitySet Name="Categories" EntityType="Catalog.Category"/>
        <EntitySet Name="Reviews"    EntityType="Catalog.Review"/>
      </EntityContainer>
    </Schema>
  </edmx:DataServices>
</edmx:Edmx>`;

describe('parseMetadata — V2', () => {
  const g = parseMetadata(V2_FIXTURE);

  test('extracts entity sets with fully-qualified types', () => {
    expect(g.entitySets).toEqual(
      expect.arrayContaining([
        { name: 'SalesOrderSet', type: 'SO_SRV.SalesOrder' },
        { name: 'ItemSet', type: 'SO_SRV.Item' },
        { name: 'CustomerSet', type: 'SO_SRV.Customer' },
      ])
    );
  });

  test('captures keys and properties on each type', () => {
    expect(g.types['SO_SRV.SalesOrder'].keys).toEqual(['SalesOrderID']);
    const propNames = g.types['SO_SRV.SalesOrder'].properties.map((p) => p.name);
    expect(propNames).toEqual(['SalesOrderID', 'CustomerName']);
  });

  test('resolves V2 nav-props via Association + ToRole', () => {
    const navs = g.types['SO_SRV.SalesOrder'].navProps;
    const toItems = navs.find((n) => n.name === 'to_Items');
    const toCust = navs.find((n) => n.name === 'to_Customer');
    expect(toItems).toEqual({ name: 'to_Items', target: 'SO_SRV.Item', cardinality: 'N' });
    expect(toCust).toEqual({ name: 'to_Customer', target: 'SO_SRV.Customer', cardinality: '1' });
  });
});

describe('parseMetadata — V4', () => {
  const g = parseMetadata(V4_FIXTURE);

  test('parses Collection(...) as N and bare type as 1', () => {
    const navs = g.types['Catalog.Product'].navProps;
    const reviews = navs.find((n) => n.name === 'Reviews');
    const category = navs.find((n) => n.name === 'Category');
    expect(reviews).toEqual({ name: 'Reviews', target: 'Catalog.Review', cardinality: 'N' });
    expect(category).toEqual({ name: 'Category', target: 'Catalog.Category', cardinality: '1' });
  });

  test('lists all entity sets', () => {
    expect(g.entitySets.map((s) => s.name).sort()).toEqual(['Categories', 'Products', 'Reviews']);
  });
});

describe('parseMetadata — edge cases', () => {
  test('returns empty graph for malformed XML', () => {
    const g = parseMetadata('<not xml');
    expect(g.entitySets).toEqual([]);
    expect(g.types).toEqual({});
  });

  test('returns empty graph for empty / non-string input', () => {
    expect(parseMetadata('').entitySets).toEqual([]);
    expect(parseMetadata(null).entitySets).toEqual([]);
    expect(parseMetadata(undefined).entitySets).toEqual([]);
  });

  test('drops nav-props with unresolvable V2 association', () => {
    const xml = `<?xml version="1.0"?>
      <edmx:Edmx xmlns:edmx="http://schemas.microsoft.com/ado/2007/06/edmx">
        <edmx:DataServices>
          <Schema xmlns="http://schemas.microsoft.com/ado/2008/09/edm" Namespace="X">
            <EntityType Name="A">
              <Key><PropertyRef Name="ID"/></Key>
              <Property Name="ID" Type="Edm.String"/>
              <NavigationProperty Name="dangling" Relationship="X.NoSuch" ToRole="X" FromRole="A"/>
            </EntityType>
            <EntityContainer Name="C"><EntitySet Name="As" EntityType="X.A"/></EntityContainer>
          </Schema>
        </edmx:DataServices>
      </edmx:Edmx>`;
    const g = parseMetadata(xml);
    expect(g.types['X.A'].navProps).toEqual([]);
  });
});

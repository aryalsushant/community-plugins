/*
 * Copyright 2025 The Backstage Authors
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { EntityProvider, catalogApiRef } from '@backstage/plugin-catalog-react';
import {
  identityApiRef,
  alertApiRef,
  errorApiRef,
} from '@backstage/frontend-plugin-api';
import { translationApiRef } from '@backstage/frontend-plugin-api';
import { renderInTestApp, TestApiProvider } from '@backstage/test-utils';
import { ServiceAnnotationFieldName } from '@backstage-community/plugin-servicenow-common';

import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { of } from 'rxjs';

import { serviceNowApiRef } from '../../api/ServiceNowBackendClient';
import { mockRefinedIncidentData } from '../../__fixtures__/mockRefinedIncidentData';
import { mockServicenowApi } from '../../__fixtures__/mockServicenowApi';

import { EntityServicenowContent } from './EntityServicenowContent';

const mockEntity = {
  apiVersion: 'backstage.io/v1alpha1',
  kind: 'Component',
  metadata: {
    name: 'mock-component',
    annotations: {
      [ServiceAnnotationFieldName]: 'service-id-123',
    },
  },
};

const mockCatalogApi = {
  getEntityByRef: jest.fn().mockResolvedValue({
    spec: { profile: { email: 'mock@example.com' } },
  }),
};

const mockIdentityApi = {
  getProfileInfo: async () => ({ email: 'mock@example.com' }),
  getBackstageIdentity: async () => ({
    type: 'user' as const,
    userEntityRef: 'user:default/mockuser',
    ownershipEntityRefs: ['user:default/mockuser'],
  }),
};

const mockAlertApi = {
  post: jest.fn(),
  alert$: jest.fn(),
};

const mockErrorApi = {
  post: jest.fn(),
  error$: jest.fn(),
};

const mockTranslationApi = {
  getTranslation: jest.fn().mockReturnValue({
    ready: true,
    t: (key: string) => key,
  }),
  translation$: jest.fn().mockReturnValue(
    of({
      ready: true,
      t: (key: string) => key,
    }),
  ),
};

describe('ServicenowContent', () => {
  const mockServiceNowApi = {
    getIncidents: jest.fn(),
  };

  const renderContent = ({
    routeEntries,
    entity = mockEntity,
  }: { routeEntries?: string[]; entity?: typeof mockEntity } = {}) =>
    renderInTestApp(
      <TestApiProvider
        apis={[
          [serviceNowApiRef, mockServiceNowApi],
          [catalogApiRef, mockCatalogApi],
          [identityApiRef, mockIdentityApi],
          [alertApiRef, mockAlertApi],
          [errorApiRef, mockErrorApi],
          [translationApiRef, mockTranslationApi as any],
        ]}
      >
        <EntityProvider entity={entity}>
          <EntityServicenowContent />
        </EntityProvider>
      </TestApiProvider>,
      { routeEntries },
    );

  const lastQueryParams = (): URLSearchParams =>
    mockServiceNowApi.getIncidents.mock.calls.at(-1)[0];

  beforeEach(() => {
    mockServiceNowApi.getIncidents.mockReset();
    mockServiceNowApi.getIncidents.mockResolvedValue({
      incidents: mockRefinedIncidentData,
      totalCount: mockRefinedIncidentData.length,
    });
  });

  it('renders the table with incident rows', async () => {
    await renderContent();

    await waitFor(() => {
      expect(mockServiceNowApi.getIncidents).toHaveBeenCalled();
    });

    expect(mockServiceNowApi.getIncidents).toHaveBeenCalledTimes(1);

    expect(
      await screen.findByText(mockRefinedIncidentData[0].number),
    ).toBeInTheDocument();

    expect(
      screen.getByText(
        `ServiceNow tickets (${mockRefinedIncidentData.length})`,
      ),
    ).toBeInTheDocument();

    // First page of incidents
    mockRefinedIncidentData.slice(0, 5).forEach(incident => {
      expect(screen.getByText(incident.number)).toBeInTheDocument();
    });
  });

  it('displays pagination dropdown', async () => {
    await renderContent();

    await waitFor(() => {
      expect(
        screen.getByText(
          `ServiceNow tickets (${mockRefinedIncidentData.length})`,
        ),
      ).toBeInTheDocument();
    });

    const dropdowns = screen.getAllByRole('combobox');
    const paginationDropdown = dropdowns.find(el =>
      el.textContent?.includes('5 rows'),
    );
    expect(paginationDropdown).toBeInTheDocument();
  });

  it('shows empty content placeholder when no incidents are available', async () => {
    mockServiceNowApi.getIncidents.mockResolvedValue({
      incidents: [],
      totalCount: 0,
    });

    await renderContent();

    await waitFor(() => {
      expect(mockServiceNowApi.getIncidents).toHaveBeenCalled();
    });
    expect(mockServiceNowApi.getIncidents).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(screen.getByTestId('no-incidents-found')).toBeInTheDocument();
    });
  });

  it('handles search input updates', async () => {
    const user = userEvent.setup();
    await renderContent();

    await waitFor(() => {
      expect(mockServiceNowApi.getIncidents).toHaveBeenCalled();
    });

    expect(
      await screen.findByText(mockRefinedIncidentData[0].number),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Search')).toBeInTheDocument();
    });

    const input = screen.getByPlaceholderText('Search');
    await user.type(input, 'INC001');
    expect(input).toHaveValue('INC001');
  });

  it('requests active incidents, newest first, by default', async () => {
    await renderContent();

    await waitFor(() => {
      expect(mockServiceNowApi.getIncidents).toHaveBeenCalled();
    });

    const params = lastQueryParams();
    expect(params.get('order')).toBe('desc');
    expect(params.get('orderBy')).toBe('sys_created_on');
    expect(params.get('state')).toBe('IN1,2,3');
  });

  it('uses state, order and orderBy from the URL when set', async () => {
    await renderContent({
      routeEntries: ['/?state=6,7,8&order=asc&orderBy=number'],
    });

    await waitFor(() => {
      expect(mockServiceNowApi.getIncidents).toHaveBeenCalled();
    });

    const params = lastQueryParams();
    expect(params.get('order')).toBe('asc');
    expect(params.get('orderBy')).toBe('number');
    expect(params.get('state')).toBe('IN6,7,8');
  });

  it('shows the newest active incidents first with the mock API', async () => {
    mockServiceNowApi.getIncidents.mockImplementation(
      mockServicenowApi.getIncidents!,
    );

    await renderContent({
      entity: {
        ...mockEntity,
        metadata: {
          ...mockEntity.metadata,
          annotations: {
            [ServiceAnnotationFieldName]: 'website-for-my-nice-service',
          },
        },
      },
    });

    expect(
      await screen.findByText('ServiceNow tickets (5)'),
    ).toBeInTheDocument();

    const numbers = screen
      .getAllByRole('rowheader')
      .map(cell => cell.textContent);
    expect(numbers).toEqual([
      'INC0001001',
      'INC0001002',
      'INC0001003',
      'INC0001009',
      'INC0001010',
    ]);
  });

  it('shows resolved incidents when the URL asks for them', async () => {
    mockServiceNowApi.getIncidents.mockImplementation(
      mockServicenowApi.getIncidents!,
    );

    await renderContent({
      routeEntries: ['/?state=6'],
      entity: {
        ...mockEntity,
        metadata: {
          ...mockEntity.metadata,
          annotations: {
            [ServiceAnnotationFieldName]: 'website-for-my-nice-service',
          },
        },
      },
    });

    expect(
      await screen.findByText('ServiceNow tickets (3)'),
    ).toBeInTheDocument();
    expect(screen.getByText('INC0001004')).toBeInTheDocument();
    expect(screen.queryByText('INC0001001')).not.toBeInTheDocument();
  });
});
